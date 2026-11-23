// Read-only HTTP audit for the user-specified plan. Stores IDs/digests only, never conversation text.
const fs=require('node:fs');const crypto=require('node:crypto');const assert=require('node:assert/strict');
const id='b676a4ed-0526-4fd5-ad57-731f2de33109';
const file='data/plan-context-preservation.json';
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
(async()=>{
 const get=async route=>{const r=await fetch('http://127.0.0.1:3000/api/plans/'+route);assert.equal(r.status,200);return r.json();};
 const plan=await get(id),messages=await get('conversation/'+id+'/messages');
 const current={id,planHash:hash(plan),messages:messages.items.map(m=>({id:m.id,hash:hash(m)}))};
 if(process.argv.includes('--verify')){const previous=JSON.parse(fs.readFileSync(file));assert.equal(current.planHash,previous.planHash,'Original plan changed');assert.deepEqual(current.messages,previous.messages,'Original conversation changed');console.log('PASS: user plan and all '+current.messages.length+' existing messages are byte-equivalent JSON hashes; audit is read-only.');}
 else{assert(!fs.existsSync(file),'Snapshot exists, use --verify');fs.writeFileSync(file,JSON.stringify(current,null,2));console.log('Recorded read-only plan/message digests: '+current.messages.length+' messages. No conversation text saved.');}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
