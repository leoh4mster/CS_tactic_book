import {mkdir,writeFile} from 'node:fs/promises';
const source='https://api.github.com/repos/MurkyYT/cs2-map-icons/contents/images/radars';
const r=await fetch(source);if(!r.ok)throw Error(`Index: ${r.status}`);const files=await r.json();
const names=['dust2','mirage','inferno','ancient','nuke','nuke_lower','anubis','cache','overpass','train','train_lower','vertigo','vertigo_lower'];
await mkdir('dist/maps',{recursive:true});
const manifest=[];
for(const name of names){const f=files.find(f=>f.name===`de_${name}_radar_psd.png`);if(!f){console.log('Unavailable:',name);continue;}const response=await fetch(f.download_url);if(!response.ok)throw Error(`${name}: ${response.status}`);await writeFile(`dist/maps/${name}.png`,Buffer.from(await response.arrayBuffer()));manifest.push({name,source:f.download_url,sha:f.sha});console.log('Downloaded:',name);}
await writeFile('dist/maps/sources.json',JSON.stringify({fetchedAt:new Date().toISOString(),source,files:manifest},null,2));
