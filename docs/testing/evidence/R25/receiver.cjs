// Ephemeral write-only loopback receiver for sanitized MCP observations. No secrets or application traffic.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const file=path.join(__dirname,'mcp.jsonl')
const server=http.createServer((req,res)=>{
 const end=status=>{res.statusCode=status;res.end()}
 if(req.method!=='POST'||req.url!=='/R25'||req.headers['x-r25']!=='case-only'||req.headers.origin||req.headers.cookie||req.headers.authorization)return end(403)
 let data='';req.setEncoding('utf8');req.on('data',chunk=>{data+=chunk;if(data.length>96000)req.destroy()});req.on('end',()=>{
  try{let x=JSON.parse(data);if(!/^[A-Z0-9._-]{3,100}$/.test(x.id)||!['PASS','FAIL','UNVERIFIED','BLOCKED'].includes(x.status)||!x.expected||!x.observed||!x.at||/cookie|bearer |demo\.|[\w.-]+@[\w-]+\.|"(?:username|email|password|token|phone|csrf|secret|credential|session_id|address|authorization)"\s*:/i.test(data))return end(422)
   fs.appendFileSync(file,JSON.stringify(x)+'\n');return end(201)
  }catch{return end(400)}
 })
});server.listen(19745,'127.0.0.1');setTimeout(()=>server.close(),80*60000).unref()
