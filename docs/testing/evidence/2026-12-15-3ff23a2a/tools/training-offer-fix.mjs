import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const results=[]; const rec=(id,name,ok,detail)=>{results.push({id,name,status:ok?'PASS':'FAIL',detail});console.log((ok?'PASS ':'FAIL ')+id+' '+name+' :: '+JSON.stringify(detail).slice(0,380))};
async function login(u,p){const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});const r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}});const j=await r.json();if(r.status()!==200)throw new Error(u+' login '+r.status());const t=j.data.csrf_token;return{ctx,raw:async(m,url,d,key)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(key)h['Idempotency-Key']=key;const rr=await ctx.request.fetch(BASE+url,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b}},get:async(url)=>{const rr=await ctx.request.get(BASE+url,{headers:{Accept:'application/json'}});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b}}}}
const admin=await login('demo.admin',process.env.ADMIN_PASSWORD);
const hr=await login('demo.hr',process.env.DEMO_SEED_PASSWORD);
const S='AI_TEST_20261215';
// Offer case 10 approval by HR (non-requester)
const dec=await hr.raw('POST','/v1/cases/10/decisions',{action:'APPROVE',comment:'AI审计测试Offer审批通过'},`offer-dec-${S}`);
rec('REC4-OFFER-APP1','HR 审批 Offer Case 10',[200,201].includes(dec.status),{status:dec.status,code:dec.body?.code,data:dec.body?.data,fields:dec.body?.data?.fields,reason:dec.body?.data?.reason});
const offers=await admin.get('/v1/recruitment/offers');
const offerId=offers.body?.data?.items?.[0]?.offer_id??offers.body?.data?.items?.[0]?.id;
rec('REC4-OFFER-R1','Offer 列表状态更新',offers.status===200,{status:offers.status,total:offers.body?.data?.total,item:offers.body?.data?.items?.[0]});
if(offerId){
 const accept=await admin.raw('POST',`/v1/recruitment/offers/${offerId}/accept`,{org_unit_id:3,employee_no:`AI_OFFER_${S}`,hire_date:'2027-01-15'},`offer-accept-${S}`);
 rec('REC4-OFFER-ACCEPT1','候选人接受 Offer 并转入职',[200,201].includes(accept.status),{status:accept.status,code:accept.body?.code,fields:accept.body?.data?.fields,data:JSON.stringify(accept.body?.data).slice(0,320)});
}
// Training: course under plan 1
const course=await admin.raw('POST','/v1/training/courses',{plan_id:1,code:`AI_COURSE2_${S}`,title:`AI测试课程2_${S}`,instructor:'AI测试讲师',delivery_mode:'ONLINE',duration_minutes:60,status:'ACTIVE'},`trn4-course-${S}`);
const courseId=course.body?.data?.course_id??course.body?.data?.id;
rec('TRN4-COURSE-C1','创建归属计划的培训课程',[200,201].includes(course.status),{status:course.status,id:courseId,fields:course.body?.data?.fields,data:JSON.stringify(course.body?.data).slice(0,240)});
const progList=await admin.get('/v1/training/programs');
const progId=progList.body?.data?.items?.[0]?.program_id??progList.body?.data?.items?.[0]?.id??2;
if(courseId&&progId){
 const sess=await admin.raw('POST','/v1/training/sessions',{program_id:progId,plan_id:1,course_id:courseId,starts_on:'2026-12-20',ends_on:'2026-12-20',starts_at:'2026-12-20T01:00:00Z',ends_at:'2026-12-20T03:00:00Z',capacity:20,location:'AI测试教室'},`trn4-sess-${S}`);
 const sessId=sess.body?.data?.session_id??sess.body?.data?.id;
 rec('TRN4-SESS-C1','创建培训场次',[200,201].includes(sess.status),{status:sess.status,id:sessId,fields:sess.body?.data?.fields,data:JSON.stringify(sess.body?.data).slice(0,260)});
 if(sessId){
  const enr=await admin.raw('POST','/v1/training/enrollments',{session_id:sessId,employment_id:1013},`trn4-enr-${S}`);
  const enrId=enr.body?.data?.enrollment_id??enr.body?.data?.id;
  rec('TRN4-ENR-C1','培训报名',[200,201].includes(enr.status),{status:enr.status,id:enrId,fields:enr.body?.data?.fields,data:JSON.stringify(enr.body?.data).slice(0,240)});
  if(enrId){
   const chk=await admin.raw('POST',`/v1/training/sessions/${sessId}/checkins`,{employment_id:1013,checked_in_at:'2026-12-20T01:05:00Z'},`trn4-chk-${S}`);
   rec('TRN4-CHK-C1','培训签到',[200,201].includes(chk.status),{status:chk.status,fields:chk.body?.data?.fields,data:JSON.stringify(chk.body?.data).slice(0,240)});
   const exam=await admin.raw('POST','/v1/training/exams',{course_id:courseId,session_id:sessId,code:`AI_EXAM2_${S}`,title:`AI测试考试2_${S}`,passing_score:60,max_score:100,publish:true},`trn4-exam-${S}`);
   const examId=exam.body?.data?.exam_id??exam.body?.data?.id;
   rec('TRN4-EXAM-C1','创建并发布考试',[200,201].includes(exam.status),{status:exam.status,id:examId,fields:exam.body?.data?.fields,data:JSON.stringify(exam.body?.data).slice(0,240)});
   if(examId){
    const att=await admin.raw('POST',`/v1/training/exams/${examId}/attempts`,{enrollment_id:enrId,score:85,answers:[]},`trn4-att-${S}`);
    rec('TRN4-ATT-C1','提交考试作答',[200,201].includes(att.status),{status:att.status,fields:att.body?.data?.fields,data:JSON.stringify(att.body?.data).slice(0,240)});
   }
   const comp=await admin.raw('POST',`/v1/training/enrollments/${enrId}/complete`,{attended:true,completion_result:'PASS',score:85,completed_on:'2026-12-20'},`trn4-comp-${S}`);
   rec('TRN4-COMP-C1','完成培训报名',[200,201].includes(comp.status),{status:comp.status,fields:comp.body?.data?.fields,data:JSON.stringify(comp.body?.data).slice(0,240)});
  }
 }
}
await admin.ctx.close(); await hr.ctx.close();
fs.writeFileSync(OUT+'/module-training-offer-fix.json',JSON.stringify({generatedAt:new Date().toISOString(),results},null,2));
const fails=results.filter(r=>r.status==='FAIL');console.log(`\nSUMMARY total=${results.length} pass=${results.length-fails.length} fail=${fails.length}`);
for(const f of fails)console.log('FAILED:',f.id,JSON.stringify(f.detail).slice(0,700));
await browser.close();
