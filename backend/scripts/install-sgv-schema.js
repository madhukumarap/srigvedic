const fs = require('node:fs');
const path = require('node:path');
const schema = path.resolve(process.argv[2] || 'prisma/schema.prisma');
const extension = fs.readFileSync(path.join(__dirname,'../prisma/sgv-extension.prisma'),'utf8');
if (!fs.existsSync(schema)) throw Error('Existing prisma/schema.prisma is required. Do not replace your existing schema.');
const original = fs.readFileSync(schema,'utf8');
const names = [...extension.matchAll(/^model\s+(\w+)/gm)].map(m=>m[1]);
const found = names.filter(name=>new RegExp('^model\\s+'+name+'\\s*\\{','m').test(original));
if (found.length === names.length) {console.log('All extension models already exist. Nothing changed.'); process.exit(0);}
if(found.length) throw Error('Partial extension detected. Review the schema manually before continuing.');
const backup = schema+'.before-sgv';
if(!fs.existsSync(backup)) fs.copyFileSync(schema,backup,fs.constants.COPYFILE_EXCL);
fs.writeFileSync(schema,original.trimEnd()+'\n\n'+extension+'\n');
console.log('Appended '+names.length+' models; preserved '+backup);
