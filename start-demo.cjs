'use strict';
// Run in this test folder only. Original app folders are never read or edited.
const os=require('node:os');
const fs=require('node:fs');
const path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');
const {start,dashboard}=require('./api/server.cjs');
const win=process.platform==='win32';
const admin=path.join(__dirname,'admin-dashboard'),mobile=path.join(__dirname,'mobile-app');
const [major,minor]=process.versions.node.split('.').map(Number);
const privateIP=ip=>/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip)&&
  ip.split('.').length===4&&ip.split('.').every(n=>/^\d{1,3}$/.test(n)&&Number(n)<=255);
let networks={};
try {networks=os.networkInterfaces();}catch{}
const interfaces=Object.entries(networks).flatMap(([name,list])=>(list||[]).map(i=>({...i,name})))
  .filter(i=>i.family==='IPv4'&&!i.internal&&privateIP(i.address));
function rank(x){return /wi-?fi|wlan|wireless/i.test(x.name)?0:/docker|wsl|virtual|vmware|vbox|tun|vpn|vethernet/i.test(x.name)?2:1;}
const ips=interfaces.sort((a,b)=>rank(a)-rank(b)).map(i=>i.address);
const override=process.argv.find(a=>a.startsWith('--ip='))?.slice(5);
const ip=override||ips[0];
function install(cwd,cli){
  if(!fs.existsSync(path.join(cwd,cli))){
    console.log('Installing test dependencies in '+path.basename(cwd)+'…');
    const result=win?spawnSync('cmd.exe',['/d','/s','/c','npm ci --no-fund --no-audit'],{cwd,stdio:'inherit'}):
      spawnSync('npm',['ci','--no-fund','--no-audit'],{cwd,stdio:'inherit'});
    if(result.status!==0||!fs.existsSync(path.join(cwd,cli)))throw Error('npm ci did not finish in '+cwd+'. Check npm access and rerun.');
  }
}
const vite='node_modules/vite/bin/vite.js', expo='node_modules/expo/bin/cli';
const children=[];
let api,closing=false;
async function shutdown(exitCode=0){
  if(closing)return;
  closing=true;
  for(const cp of children)if(cp.exitCode===null&&!cp.killed)cp.kill();
  if(api)await api.stop();
  process.exitCode=exitCode;
}
function launch(cwd,cli,args,env,interactive){
  const p=spawn(process.execPath,[path.join(cwd,cli),...args],{
    cwd,env:{...process.env,...env},stdio:interactive?'inherit':['ignore','inherit','inherit']
  });
  children.push(p);
  p.on('error',e=>{console.error(e.message);void shutdown(1);});
  p.on('exit',(code)=>{if(!closing)void shutdown(code||0);});
}
async function main(){
  if(major<22||(major===22&&minor<13))throw Error('Use Node.js 22.13 or later for the bundled Expo project.');
  for(const folder of [admin,mobile]){
    for(const file of ['package.json','package-lock.json','src'])if(!fs.existsSync(path.join(folder,file)))throw Error('Missing '+path.join(folder,file)+'. Extract the full ZIP.');
  }
  if(!ip||!privateIP(ip)||(ips.length>0&&!ips.includes(ip)))throw Error('Connect your laptop and phone to private Wi-Fi. Run node start-demo.cjs --ip=YOUR_WIFI_IPV4');
  console.log('Laptop IPs: '+ips.join(', ')+'\nSelected: '+ip);
  if(process.argv.includes('--check')){console.log('Both project folders and the selected IP look valid.');return;}
  install(admin,vite);
  install(mobile,expo);
  api=await start();
  console.log('\nSGV | LOCAL DELIVERY TEST\nDashboard: '+dashboard+'/admin-dashboard/\nPhone health: http://'+ip+':4022/api/v1/health\nScan the Expo QR on Android. Press Ctrl+C to stop the test.\n');
  launch(admin,vite,['--host','127.0.0.1','--port','5188','--strictPort','--base','/admin-dashboard/','--open','/admin-dashboard/'],{},false);
  launch(mobile,expo,['start','--go','--lan','--clear','--port','8091'],{
    EXPO_PUBLIC_SGV_TEST_IP:ip,EXPO_PUBLIC_ENABLE_SHOP_PAYMENTS:'false',
    EXPO_PUBLIC_ENABLE_BOOKING_PAYMENTS:'false',REACT_NATIVE_PACKAGER_HOSTNAME:ip
  },true);
}
process.once('SIGINT',()=>void shutdown());
process.once('SIGTERM',()=>void shutdown());
main().catch(e=>{console.error(e.message);void shutdown(1);});
