import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = resolve(import.meta.dirname, '..');
const checks=[];
function check(name, ok, detail='') { checks.push({name, status:ok?'PASS':'FAIL',detail}); console.log(`${ok?'PASS':'FAIL'} ${name}${detail?' — '+detail:''}`); }
for (const p of ['package.json','package-lock.json','src/App.tsx','server/package.json','server/index.js','server/.env.example']) check(`Required file: ${p}`,existsSync(join(root,p)));
const ignore=readFileSync(join(root,'.gitignore'),'utf8');
check('Environment files ignored',/(^|\n)\s*\.?\*?\.env(?:\*|\s|$)/m.test(ignore) || ignore.split(/\r?\n/).some(x=>x.trim()==='.env'));
check('No server .env bundled',!existsSync(join(root,'server/.env')));
const scripts=JSON.parse(readFileSync(join(root,'package.json'),'utf8')).scripts||{};
for(const s of ['build','typecheck','lint'])check(`npm script ${s}`,!!scripts[s]);
function walk(d){return readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(d,e.name)):[join(d,e.name)]);}
const js=walk(join(root,'server')).filter(x=>x.endsWith('.js')&&!x.includes('node_modules'));
for(const f of js){const r=spawnSync('node',['--check',f],{encoding:'utf8'});check(`Syntax ${f.slice(root.length+1)}`,r.status===0,(r.stderr||'').trim().slice(0,150));}
const dependencies=existsSync(join(root,'node_modules/.bin/tsc'));
check('Frontend dependencies installed',dependencies,'Run npm ci when FAIL');
if(dependencies){for(const [name,args] of [['TypeScript',['run','typecheck']],['ESLint',['run','lint']],['Production build',['run','build']]]){const r=spawnSync('npm',args,{cwd:root,encoding:'utf8',shell:process.platform==='win32',timeout:120000});check(name,r.status===0,((r.stderr||r.stdout||'').trim().slice(-300)));}}
console.log(`\n${checks.filter(x=>x.status==='PASS').length}/${checks.length} automated checks passed. External integrations require manual tests.`);
if(checks.some(x=>x.status==='FAIL'))process.exitCode=1;
