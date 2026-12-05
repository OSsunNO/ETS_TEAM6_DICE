const {createServer} = require('node:http');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {createAgent, AgentError} = require('./agent-api.cjs');

const PAGE = readFileSync(join(__dirname,'index.html'));
const LIMIT = 16_384;
const SECURITY = {
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
};

function json(res,status,value) {
  res.writeHead(status,{...SECURITY,'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}

async function parseJson(req) {
  let size=0;
  const chunks=[];
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>LIMIT) throw new AgentError(413,'질문이 너무 길어요.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AgentError(400,'요청 형식을 확인해 주세요.'); }
}

function handler(agent, port) {
  const host='127.0.0.1:'+port;
  let active=0;
  return async (req,res) => {
    const origin=req.headers.origin;
    if (req.headers.host!==host || (origin && origin!=='http://'+host)) {
      return json(res,403,{error:'이 데모의 로컬 주소를 사용해 주세요.'});
    }
    if (req.method==='GET' && req.url==='/') {
      res.writeHead(200,{...SECURITY,'Content-Type':'text/html; charset=utf-8'});
      return res.end(PAGE);
    }
    if (req.method==='GET' && req.url==='/api/status') {
      return json(res,200,{enabled:agent.enabled,model:agent.enabled?agent.model:null});
    }
    if (req.method==='POST' && req.url==='/api/agent') {
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
        return json(res,415,{error:'JSON 질문만 받을 수 있어요.'});
      }
      if (Number(req.headers['content-length'])>LIMIT) return json(res,413,{error:'질문이 너무 길어요.'});
      if (active>=2) return json(res,429,{error:'진행 중인 조사가 끝난 후 다시 보내 주세요.'});
      active++;
      const controller=new AbortController();
      res.once('close',()=>controller.abort());
      try {
        const reply=await agent.answer(await parseJson(req),{signal:controller.signal});
        if (!res.destroyed) return json(res,200,reply);
      }
      catch (err) {
        if (res.destroyed) return;
        const known=err instanceof AgentError;
        return json(res,known?err.status:500,{error:known?err.message:'조사 서버가 요청을 처리하지 못했어요.'});
      } finally { active--; }
    }
    return json(res,404,{error:'이 경로는 찾을 수 없어요.'});
  };
}

if (require.main === module) {
  const port=Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port<1024 || port>65535) throw new Error('PORT는 1024~65535 사이여야 합니다.');
  const agent=createAgent({apiKey:process.env.OPENAI_API_KEY?.trim(),model:process.env.OPENAI_MODEL || undefined});
  const server=createServer({requestTimeout:20_000,headersTimeout:10_000},handler(agent,port));
  server.on('error',error=>{
    console.error(error.code==='EADDRINUSE'?'이 포트가 이미 사용 중입니다. PORT를 변경해 다시 실행해 주세요.':error.message);
    process.exitCode=1;
  });
  server.listen(port,'127.0.0.1',()=>{
    const url='http://127.0.0.1:'+port;
    console.log('Temporal GraphRAG · '+url);
    console.log(agent.enabled?'OpenAI 모드를 선택할 수 있습니다. 기본 모델: '+agent.model:'API 키 없이 로컬 데모로 실행합니다.');
    if (process.argv.includes('--open') && process.platform==='darwin') {
      const {spawn}=require('node:child_process');
      spawn('open',[url],{stdio:'ignore'}).on('error',()=>{});
    }
  });
}
module.exports={handler};
