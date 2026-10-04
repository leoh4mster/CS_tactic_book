-- Append-only migration. Run AFTER 202610040001_accounts_teams.sql.
-- All mutations serialize on the team row, then the tactic row. This is also
-- the lock order used by captain removal, so revoked members cannot race saves.
begin;
create table public.tb_tactics (
  team_id uuid not null references public.tb_teams(id) on delete cascade,
  id uuid not null,
  document jsonb not null,
  history jsonb not null default '[]',
  version bigint not null default 1 check (version > 0),
  deleted_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users(id) on delete restrict,
  lease_user uuid references auth.users(id) on delete set null,
  lease_session uuid,
  lease_until timestamptz,
  last_operation uuid,
  last_fingerprint text,
  primary key (team_id, id),
  check (jsonb_typeof(document) = 'object' and octet_length(document::text) <= 262144),
  check (jsonb_typeof(history) = 'array' and jsonb_array_length(history) <= 30 and octet_length(history::text) <= 2097152)
);
alter table public.tb_tactics enable row level security;
revoke all on public.tb_tactics from public, anon, authenticated;
create policy tb_tactic_read on public.tb_tactics for select to authenticated using (tb_private.is_member(team_id));
-- No table grants: even lease session identifiers are private. Read via RPCs.

create function tb_private.json_text(p_value jsonb, p_max integer) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p_value) = 'string' and char_length(p_value #>> '{}') <= p_max, false);
$$;
create function tb_private.validate_tactic(p_doc jsonb, p_team uuid, p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare s jsonb; m jsonb; v jsonb; step_ids text[] := '{}'; mark_ids text[]; k text; f text;
begin
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' or octet_length(p_doc::text) > 262144
    or p_doc->>'id' is distinct from p_id::text or p_doc->>'team' is distinct from p_team::text
    or coalesce(p_doc->>'map','') not in ('Dust2','Mirage','Inferno','Ancient','Nuke','Anubis','Cache','Overpass','Train','Vertigo')
    or coalesce(p_doc->>'side','') not in ('T','CT') or coalesce(p_doc->>'status','') not in ('草稿','可用','归档') then
    raise exception 'Invalid tactic identity' using errcode = '22023';
  end if;
  foreach k in array array['title','target','economy','tags','summary'] loop
    if not tb_private.json_text(p_doc->k, case k when 'tags' then 500 when 'summary' then 2000 else 100 end) then
      raise exception 'Invalid tactic text' using errcode = '22023';
    end if;
  end loop;
  if btrim(p_doc->>'title') = '' or jsonb_typeof(p_doc->'roles') is distinct from 'array'
    or jsonb_typeof(p_doc->'steps') is distinct from 'array' then
    raise exception 'Invalid tactic arrays' using errcode = '22023';
  end if;
  if jsonb_array_length(p_doc->'roles') <> 5 or jsonb_array_length(p_doc->'steps') not between 1 and 100 then
    raise exception 'Invalid tactic size' using errcode = '22023';
  end if;
  for v in select value from jsonb_array_elements(p_doc->'roles') loop
    if not tb_private.json_text(v,100) then raise exception 'Invalid role' using errcode = '22023'; end if;
  end loop;
  for s in select value from jsonb_array_elements(p_doc->'steps') loop
    if jsonb_typeof(s) is distinct from 'object' or not tb_private.json_text(s->'id',100)
      or coalesce(s->>'id','') = '' or s->>'id' = any(step_ids)
      or not tb_private.json_text(s->'name',100) or not tb_private.json_text(s->'note',10000)
      or jsonb_typeof(s->'tasks') is distinct from 'array' or jsonb_typeof(s->'marks') is distinct from 'array' then
      raise exception 'Invalid step' using errcode = '22023';
    end if;
    if jsonb_array_length(s->'tasks') <> 5 or jsonb_array_length(s->'marks') > 2000 then
      raise exception 'Invalid step size' using errcode = '22023';
    end if;
    step_ids := array_append(step_ids,s->>'id'); mark_ids := '{}';
    for v in select value from jsonb_array_elements(s->'tasks') loop
      if not tb_private.json_text(v,20000) then raise exception 'Invalid task' using errcode = '22023'; end if;
    end loop;
    for m in select value from jsonb_array_elements(s->'marks') loop
      k := m->>'kind'; f := m->>'floor';
      if jsonb_typeof(m) is distinct from 'object' or not tb_private.json_text(m->'id',100)
        or coalesce(m->>'id','') = '' or m->>'id' = any(mark_ids)
        or coalesce(k,'') not in ('player','route','smoke','flash','molotov','he','text')
        or coalesce(f,'') not in ('upper','lower') or (f = 'lower' and p_doc->>'map' not in ('Nuke','Vertigo','Train'))
        or jsonb_typeof(m->'role') is distinct from 'number' or (m->>'role')::numeric not in (0,1,2,3,4) then
        raise exception 'Invalid mark' using errcode = '22023';
      end if;
      mark_ids := array_append(mark_ids,m->>'id');
      foreach k in array case when m->>'kind' = 'route' then array['x','y','x2','y2'] else array['x','y'] end loop
        if jsonb_typeof(m->k) is distinct from 'number' or abs((m->>k)::numeric) > 10000 then
          raise exception 'Invalid coordinate' using errcode = '22023';
        end if;
      end loop;
      if m->>'kind' = 'text' and not tb_private.json_text(m->'text',200) then
        raise exception 'Invalid annotation' using errcode = '22023';
      end if;
    end loop;
  end loop;
end;
$$;

create function tb_private.tactic_row(p_row public.tb_tactics, p_history boolean default true) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('tactic', p_row.document || jsonb_build_object('history',case when p_history then p_row.history else '[]'::jsonb end),
    'version',p_row.version,'deletedAt',case when p_row.deleted_at is null then null else floor(extract(epoch from p_row.deleted_at)*1000) end,
    'updatedBy',p_row.updated_by);
$$;
create function tb_private.lock_member_team(p_team uuid) returns uuid
language plpgsql set search_path = '' as $$
declare u uuid := tb_private.require_user();
begin
  perform 1 from public.tb_teams where id = p_team for update;
  if not found or not tb_private.is_member(p_team) then raise exception 'Team unavailable' using errcode = '42501'; end if;
  return u;
end;
$$;

create function public.tb_list_tactics(p_team uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform tb_private.require_user();
  if not tb_private.is_member(p_team) then raise exception 'Team unavailable' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(tb_private.tactic_row(t,false) order by updated_at desc) from public.tb_tactics t where team_id=p_team),'[]'::jsonb);
end;
$$;
create function public.tb_get_tactic(p_team uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.tb_tactics;
begin
  perform tb_private.require_user();
  if not tb_private.is_member(p_team) then raise exception 'Team unavailable' using errcode = '42501'; end if;
  select * into r from public.tb_tactics where team_id=p_team and id=p_id;
  if not found then raise exception 'Tactic unavailable' using errcode = '42501'; end if;
  return tb_private.tactic_row(r);
end;
$$;

create function public.tb_acquire_tactic(p_team uuid, p_id uuid, p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := tb_private.lock_member_team(p_team); r public.tb_tactics; acquired boolean; holder text;
begin
  if p_session is null then raise exception 'Session required' using errcode = '22023'; end if;
  select * into r from public.tb_tactics where team_id=p_team and id=p_id for update;
  if not found then raise exception 'Tactic unavailable' using errcode = '42501'; end if;
  acquired := r.lease_until is null or r.lease_until <= clock_timestamp() or (r.lease_user=u and r.lease_session=p_session);
  if acquired then
    update public.tb_tactics set lease_user=u,lease_session=p_session,lease_until=clock_timestamp()+interval '90 seconds'
      where team_id=p_team and id=p_id returning * into r;
  end if;
  select display_name into holder from public.tb_profiles where id=r.lease_user;
  return tb_private.tactic_row(r) || jsonb_build_object('acquired',acquired,'holder',coalesce(holder,'队员'),'ttl',greatest(0,extract(epoch from (r.lease_until-clock_timestamp()))*1000));
end;
$$;
create function public.tb_renew_tactic(p_team uuid, p_id uuid, p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := tb_private.lock_member_team(p_team); r public.tb_tactics;
begin
  select * into r from public.tb_tactics where team_id=p_team and id=p_id for update;
  if not found or r.lease_user is distinct from u or r.lease_session is distinct from p_session or r.lease_until <= clock_timestamp() then
    raise exception 'Editing lease lost' using errcode = '55P03';
  end if;
  update public.tb_tactics set lease_until=clock_timestamp()+interval '90 seconds' where team_id=p_team and id=p_id;
  return jsonb_build_object('ttl',90000,'version',r.version);
end;
$$;
create function public.tb_release_tactic(p_team uuid, p_id uuid, p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := tb_private.lock_member_team(p_team);
begin
  update public.tb_tactics set lease_user=null,lease_session=null,lease_until=null
    where team_id=p_team and id=p_id and lease_user=u and lease_session=p_session;
end;
$$;

create function public.tb_save_tactic(p_team uuid, p_id uuid, p_session uuid, p_version bigint,
  p_document jsonb, p_deleted boolean, p_operation uuid, p_import_history jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := tb_private.lock_member_team(p_team); r public.tb_tactics; d jsonb; h jsonb; item jsonb; name text; fingerprint text; at_ms numeric;
begin
  if p_session is null or p_operation is null or p_deleted is null or p_version is null then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  perform tb_private.validate_tactic(p_document,p_team,p_id);
  fingerprint := encode(sha256(convert_to(jsonb_build_object('doc',p_document,'deleted',p_deleted,'history',p_import_history)::text,'UTF8')),'hex');
  select * into r from public.tb_tactics where team_id=p_team and id=p_id for update;
  if found then
    -- A lost HTTP response can be retried with the SAME operation and payload.
    -- A subsequent save changes last_operation, so this cannot hide conflicts.
    if r.last_operation=p_operation and r.updated_by=u and r.last_fingerprint=fingerprint then return tb_private.tactic_row(r); end if;
    if p_import_history is not null then raise exception 'Import only creates copies' using errcode = '22023'; end if;
    if r.version <> p_version then raise exception 'Version changed' using errcode = '40001'; end if;
    if r.lease_user is distinct from u or r.lease_session is distinct from p_session or r.lease_until <= clock_timestamp() then
      raise exception 'Editing lease lost' using errcode = '55P03';
    end if;
    h := r.history;
  else
    if p_version <> 0 then raise exception 'Version changed' using errcode = '40001'; end if;
    if (select count(*) from public.tb_tactics where team_id=p_team) >= 200 then raise exception 'Team tactic limit reached' using errcode = '23514'; end if;
    h := '[]'::jsonb;
    if p_import_history is not null then
      if jsonb_typeof(p_import_history) <> 'array' or jsonb_array_length(p_import_history)>30 or octet_length(p_import_history::text)>2097152 then
        raise exception 'Import history too large' using errcode = '22023';
      end if;
      for item in select value from jsonb_array_elements(p_import_history) loop
        perform tb_private.validate_tactic(item->'data',p_team,p_id);
        if jsonb_typeof(item->'at') is distinct from 'number' or not tb_private.json_text(item->'label',100) then
          raise exception 'Invalid import history' using errcode = '22023';
        end if;
        h := h || jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'at',item->'at','label',item->>'label',
          'by','导入记录（作者未验证）','data',(item->'data')-'history'));
      end loop;
    end if;
  end if;
  select display_name into name from public.tb_profiles where id=u;
  at_ms := floor(extract(epoch from clock_timestamp())*1000);
  d := (p_document - 'history') || jsonb_build_object('updated',at_ms);
  -- Only the database assigns the author and timestamp of a cloud revision.
  h := jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'at',at_ms,'by',coalesce(name,'队员')||' · '||u::text,
    'label',case when p_deleted then '移入回收站' when r.deleted_at is not null then '从回收站恢复' else '云端保存' end,'data',d)) || h;
  select coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb) into h from jsonb_array_elements(h) with ordinality where ordinality<=30;
  while octet_length(h::text)>2097152 loop h := h - (jsonb_array_length(h)-1); end loop;
  insert into public.tb_tactics(team_id,id,document,history,version,deleted_at,updated_by,lease_user,lease_session,lease_until,last_operation,last_fingerprint)
    values(p_team,p_id,d,h,1,case when p_deleted then clock_timestamp() else null end,u,u,p_session,clock_timestamp()+interval '90 seconds',p_operation,fingerprint)
    on conflict(team_id,id) do update set document=d,history=h,version=tb_tactics.version+1,
      deleted_at=case when p_deleted then coalesce(tb_tactics.deleted_at,clock_timestamp()) else null end,
      updated_at=clock_timestamp(),updated_by=u,lease_until=clock_timestamp()+interval '90 seconds',last_operation=p_operation,last_fingerprint=fingerprint
    returning * into r;
  return tb_private.tactic_row(r);
end;
$$;
revoke all on function tb_private.json_text(jsonb,integer),tb_private.validate_tactic(jsonb,uuid,uuid),
  tb_private.tactic_row(public.tb_tactics,boolean),tb_private.lock_member_team(uuid) from public,anon,authenticated;
revoke all on function public.tb_list_tactics(uuid),public.tb_get_tactic(uuid,uuid),public.tb_acquire_tactic(uuid,uuid,uuid),
  public.tb_renew_tactic(uuid,uuid,uuid),public.tb_release_tactic(uuid,uuid,uuid),public.tb_save_tactic(uuid,uuid,uuid,bigint,jsonb,boolean,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.tb_list_tactics(uuid),public.tb_get_tactic(uuid,uuid),public.tb_acquire_tactic(uuid,uuid,uuid),
  public.tb_renew_tactic(uuid,uuid,uuid),public.tb_release_tactic(uuid,uuid,uuid),public.tb_save_tactic(uuid,uuid,uuid,bigint,jsonb,boolean,uuid,jsonb) to authenticated;
commit;
