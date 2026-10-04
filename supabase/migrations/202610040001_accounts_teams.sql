-- Independent deployment only. This does not change the existing Sites prototype.
-- Auth owns credentials; these tables contain only identities and team metadata.
begin;
create schema if not exists tb_private;
revoke all on schema tb_private from public, anon, authenticated;
grant usage on schema tb_private to authenticated;

create table public.tb_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40)
);
create table public.tb_teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100 and name = btrim(name)),
  captain_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create table public.tb_members (
  team_id uuid not null references public.tb_teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index tb_members_user_team on public.tb_members(user_id, team_id);
create table public.tb_invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.tb_teams(id) on delete cascade,
  token_hash text not null unique check (char_length(token_hash) = 64),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  redeemed_at timestamptz,
  revoked_at timestamptz,
  check (expires_at > created_at)
);
create index tb_invites_team on public.tb_invites(team_id);

alter table public.tb_profiles enable row level security;
alter table public.tb_teams enable row level security;
alter table public.tb_members enable row level security;
alter table public.tb_invites enable row level security;
-- No direct client writes, including UPDATE of captain_id and INSERT of membership.
revoke all on public.tb_profiles, public.tb_teams, public.tb_members, public.tb_invites from public, anon, authenticated;
grant select on public.tb_profiles, public.tb_teams, public.tb_members to authenticated;
grant select (id, team_id, created_at, expires_at, redeemed_at, revoked_at) on public.tb_invites to authenticated;

-- Definer is necessary to avoid recursive membership RLS. Empty search_path and
-- qualified table names keep callers from substituting objects. Only booleans leak.
create function tb_private.is_member(p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.tb_members where team_id = p_team and user_id = (select auth.uid()));
$$;
create function tb_private.is_captain(p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.tb_teams t join public.tb_members m on m.team_id = t.id
    where t.id = p_team and t.captain_id = (select auth.uid()) and m.user_id = (select auth.uid()));
$$;
create function tb_private.can_see_profile(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user = (select auth.uid()) or exists(
    select 1 from public.tb_members mine join public.tb_members theirs using(team_id)
    where mine.user_id = (select auth.uid()) and theirs.user_id = p_user);
$$;
revoke all on function tb_private.is_member(uuid), tb_private.is_captain(uuid), tb_private.can_see_profile(uuid) from public, anon, authenticated;
grant execute on function tb_private.is_member(uuid), tb_private.is_captain(uuid), tb_private.can_see_profile(uuid) to authenticated;
create policy tb_team_read on public.tb_teams for select to authenticated using (tb_private.is_member(id));
create policy tb_member_read on public.tb_members for select to authenticated using (tb_private.is_member(team_id));
create policy tb_profile_read on public.tb_profiles for select to authenticated using (tb_private.can_see_profile(id));
create policy tb_invite_read on public.tb_invites for select to authenticated using (tb_private.is_captain(team_id));

create function tb_private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  return v_user;
end;
$$;
revoke all on function tb_private.require_user() from public, anon, authenticated;

create function public.tb_ensure_profile() returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := tb_private.require_user(); v_name text;
begin
  select left(btrim(coalesce(raw_user_meta_data ->> 'display_name', '')), 40) into v_name
    from auth.users where id = v_user;
  if not found then raise exception 'Authentication required' using errcode = '28000'; end if;
  if v_name = '' then v_name := '队员-' || left(v_user::text, 8); end if;
  insert into public.tb_profiles(id, display_name) values(v_user, v_name) on conflict(id) do nothing;
end;
$$;

create function public.tb_create_team(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := tb_private.require_user(); v_team uuid;
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100 then
    raise exception 'Invalid team name' using errcode = '22023';
  end if;
  -- Account lock prevents parallel requests exceeding the 100-team membership limit.
  perform 1 from auth.users where id = v_user for update;
  perform public.tb_ensure_profile();
  if (select count(*) from public.tb_members where user_id = v_user) >= 100 then
    raise exception 'Team limit reached' using errcode = '23514';
  end if;
  insert into public.tb_teams(name, captain_id) values(btrim(p_name), v_user) returning id into v_team;
  insert into public.tb_members(team_id, user_id) values(v_team, v_user);
  return v_team;
end;
$$;

create function public.tb_create_invite(p_team uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := tb_private.require_user(); v_id uuid; v_token text; v_expires timestamptz;
begin
  perform 1 from public.tb_teams where id = p_team for update;
  if not tb_private.is_captain(p_team) then raise exception 'Captain required' using errcode = '42501'; end if;
  if (select count(*) from public.tb_invites where team_id = p_team and redeemed_at is null
    and revoked_at is null and expires_at > clock_timestamp()) >= 32 then
    raise exception 'Invite limit reached' using errcode = '23514';
  end if;
  -- Two independently generated UUIDs provide 244 random bits; only the SHA-256
  -- hash is persisted. The bearer token is returned exactly once to the captain.
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.tb_invites(team_id, token_hash) values(p_team, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'))
    returning id, expires_at into v_id, v_expires;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
end;
$$;

create function public.tb_redeem_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := tb_private.require_user(); v_invite public.tb_invites%rowtype; v_team uuid; v_hash text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invite' using errcode = '22023';
  end if;
  v_hash := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  select team_id into v_team from public.tb_invites where token_hash = v_hash;
  if not found then raise exception 'Invalid invite' using errcode = '22023'; end if;
  -- All invite/remove operations lock team THEN invitation, avoiding lock inversion.
  -- Account first also serializes create/redeem membership limits for one account.
  perform 1 from auth.users where id = v_user for update;
  perform 1 from public.tb_teams where id = v_team for update;
  select * into v_invite from public.tb_invites where token_hash = v_hash for update;
  if not found or v_invite.revoked_at is not null or v_invite.redeemed_at is not null
    or v_invite.expires_at <= clock_timestamp() then
    raise exception 'Invalid invite' using errcode = '22023';
  end if;
  -- Opening one's own link does not consume it; another player can still use it.
  if tb_private.is_member(v_team) then return v_team; end if;
  if (select count(*) from public.tb_members where team_id = v_team) >= 100
    or (select count(*) from public.tb_members where user_id = v_user) >= 100 then
    raise exception 'Membership limit reached' using errcode = '23514';
  end if;
  perform public.tb_ensure_profile();
  insert into public.tb_members(team_id, user_id) values(v_team, v_user);
  update public.tb_invites set redeemed_at = clock_timestamp() where id = v_invite.id;
  return v_team;
end;
$$;

create function public.tb_revoke_invite(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := tb_private.require_user(); v_team uuid;
begin
  select team_id into v_team from public.tb_invites where id = p_id;
  if not found then raise exception 'Invite unavailable' using errcode = '42501'; end if;
  perform 1 from public.tb_teams where id = v_team for update;
  if not tb_private.is_captain(v_team) then raise exception 'Captain required' using errcode = '42501'; end if;
  update public.tb_invites set revoked_at = coalesce(revoked_at, clock_timestamp()) where id = p_id;
end;
$$;

create function public.tb_remove_member(p_team uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := tb_private.require_user();
begin
  perform 1 from public.tb_teams where id = p_team for update;
  if not tb_private.is_captain(p_team) then raise exception 'Captain required' using errcode = '42501'; end if;
  if p_user = v_user then raise exception 'Cannot remove captain' using errcode = '22023'; end if;
  delete from public.tb_members where team_id = p_team and user_id = p_user;
  -- Invalidate existing unused links so a removed player cannot rejoin with an old
  -- bearer token. The captain can deliberately issue a new invitation afterwards.
  update public.tb_invites set revoked_at = clock_timestamp() where team_id = p_team
    and revoked_at is null and redeemed_at is null;
end;
$$;

-- SQL functions are executable by PUBLIC by default: explicitly close that path.
revoke all on function public.tb_ensure_profile(), public.tb_create_team(text), public.tb_create_invite(uuid),
  public.tb_redeem_invite(text), public.tb_revoke_invite(uuid), public.tb_remove_member(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.tb_ensure_profile(), public.tb_create_team(text), public.tb_create_invite(uuid),
  public.tb_redeem_invite(text), public.tb_revoke_invite(uuid), public.tb_remove_member(uuid, uuid) to authenticated;
commit;
