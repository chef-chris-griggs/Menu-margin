// Keep cache keys identical to the URLs actually requested on first load.
import {readFileSync,writeFileSync} from 'node:fs';
const read=path=>readFileSync(path,'utf8');
const paths=new Set(['./','./index.html','./privacy.html','./help.html','./terms.html','./manifest.webmanifest','./icons/favicon.png','./icons/miseenprice-logo.jpg','./icons/icon-180.png','./icons/icon-192.png','./icons/icon-512.png']);
for(const [,path] of read('index.html').matchAll(/(?:src|href)="(\.\/[^"]+\.(?:m?js|css)(?:\?[^"]*)?)"/g)){
 paths.add(path);
 if(path.includes('.mjs')){
  const file=path.split('?')[0];
  for(const [,dep] of read(file).matchAll(/from ['"]\.\/([^'"]+)['"]/g))
   paths.add(file.slice(0,file.lastIndexOf('/')+1)+dep);
 }
}
const sw=read('sw.js');
const updated=sw.replace(/const SHELL = \[[\s\S]*?\];/,'const SHELL = '+JSON.stringify([...paths],null,2)+';');
if(!sw.includes('const SHELL = [')||paths.size<30)throw Error('Offline manifest not found');
if(process.argv.includes('--write'))writeFileSync('sw.js',updated);
else if(updated!==sw)throw Error('Run node scripts/sync-offline.mjs --write and bump CACHE_NAME in sw.js');

