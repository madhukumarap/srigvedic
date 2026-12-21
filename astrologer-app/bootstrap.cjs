// Copy compatible Expo versions from your existing app rather than guessing SDK versions.
const fs=require('node:fs'), path=require('node:path');
const target=path.join(__dirname,'package.json');
if(fs.existsSync(target)&&!process.argv.includes('--replace'))throw Error('package.json already exists. Pass --replace to regenerate from your existing app (a backup is made).');
const source=path.resolve(process.argv[2]||path.join(__dirname,'../mobile-app/package.json'));
const base=JSON.parse(fs.readFileSync(source,'utf8'));
const required=['expo','react','react-native','expo-secure-store','react-native-safe-area-context'];
const dependencies=Object.fromEntries(required.map(k=>{const v=base.dependencies?.[k];if(!v)throw Error('Missing '+k+' in '+source+'. Install it in the existing app with npx expo install first.');return[k,v];}));
const devDependencies=Object.fromEntries(['typescript','@types/react'].flatMap(k=>base.devDependencies?.[k]?[[k,base.devDependencies[k]]]:[]));
if(fs.existsSync(target))fs.copyFileSync(target,target+'.before-bootstrap');
fs.writeFileSync(target,JSON.stringify({name:'sri-g-vedic-team',version:'1.0.0',private:true,main:'index.ts',scripts:{start:'expo start',android:'expo run:android',ios:'expo run:ios',typecheck:'tsc --noEmit'},dependencies,devDependencies},null,2)+'\n');
console.log('Created package.json with the existing Expo SDK versions. Run npm install.');
