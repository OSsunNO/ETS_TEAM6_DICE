const Temporal = (() => {
  const VERSION = '1.1';
  const roles = {
    operator: { projects: ['A'], canImport: false },
    admin: { projects: ['A', 'B'], canImport: true }
  };
  const scope = { project: 'A', service: 'search-api', environment: 'prod' };
  const date = '2026-11-01';
  const dayMs = 86400000;
  const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key);
  const allowed = (role, project) => own(roles, role) && roles[role].projects.includes(project);
  const token = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(v);
  const line = v => typeof v === 'string' && v.trim() !== '' && v.length <= 240;
  const list = v => Array.isArray(v) && v.length <= 100 && v.every(token);
  const keys = ['project','service','environment','type','source','id','revision','occurredAt','summary'];
  const deploymentKeys = ['action','status','effectiveAt','version','config','changeIds','issueIds','rollbackOf'];
  const changeKeys = ['target','issueIds'];
  const issueKeys = ['issueKind','firstOccurredAt','deploymentId','changeIds'];
  const optionalKeys = ['sourceAvailable'];
  const stamp = time => date + 'T' + time + (time.length === 5 ? ':00' : '') + '+09:00';
  const groupKey = r => [r.project, r.source, r.id].join('/');
  const exactKey = r => groupKey(r) + '/' + r.revision;
  const sameScope = (r, s) => ['project','service','environment'].every(k => r[k] === s[k]);
  const isState = r => r.type === 'deployment' && r.status === 'success';
  const evidenceTime = r => isState(r) ? r.effectiveAt : r.firstOccurredAt || r.occurredAt;
  const timeValue = value => {
    const m = typeof value === 'string' && value.match(/^(\d{4})-(\d\d)-(\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
    if (!m) return NaN;
    const calendar = new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T00:00:00Z');
    if (!Number.isFinite(+calendar) || calendar.getUTCDate() !== Number(m[3])) return NaN;
    return Date.parse(value);
  };
  function baseRecord(id, type, time, summary, properties, scopeOverride = {}) {
    const source = { deployment:'deploy-log', change:'change-log', issue:'issue-log' }[type];
    return { ...scope, ...scopeOverride, type, source, id, revision:1, occurredAt:stamp(time), summary, ...properties };
  }
  const initial = [
    baseRecord('D-01','deployment','09:00','v1.4 운영 배포',{action:'deploy',status:'success',effectiveAt:stamp('09:00'),version:'v1.4',config:'cfg-07'}),
    baseRecord('C-21','change','09:52','검색 캐시 코드 변경',{target:'code'}),
    baseRecord('C-22','change','10:01','타임아웃 설정 변경',{target:'config'}),
    baseRecord('C-23','change','10:04','재시도 설정 변경',{target:'config'}),
    baseRecord('D-02','deployment','10:05','v1.5 운영 배포',{action:'deploy',status:'success',effectiveAt:stamp('10:05'),version:'v1.5',config:'cfg-08',changeIds:['C-21','C-22']}),
    baseRecord('I-17','issue','10:20','응답 지연 발생',{issueKind:'incident',firstOccurredAt:stamp('10:20'),deploymentId:'D-02'}),
    baseRecord('C-90','change','10:03','검증 환경 설정 변경',{target:'config'},{environment:'staging'})
  ];
  const rollback = baseRecord('D-03','deployment','10:40','v1.4로 롤백',{action:'rollback',status:'success',effectiveAt:stamp('10:40'),version:'v1.4',config:'cfg-07',rollbackOf:'D-02'});
  const privateSample = baseRecord('B-71','change','10:00','프로젝트 B 전용 합성 기록',{target:'code'},{project:'B',service:'build-api'});
  const unavailable = baseRecord('C-24','change','10:13','지표 수집 설정 변경',{target:'config',sourceAvailable:false});
  const collision = baseRecord('D-04','deployment','10:05','상충하는 배포 기록',{action:'deploy',status:'success',effectiveAt:stamp('10:05'),version:'v1.6',config:'cfg-09'});

  function normalize(record) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) throw Error('기록은 JSON 객체여야 합니다.');
    const invalidKey = ['project','service','environment','source','id'].find(k => !token(record[k]));
    if (invalidKey) throw Error(invalidKey + ' 값이 없거나 형식이 올바르지 않습니다.');
    if (!Number.isSafeInteger(record.revision) || record.revision < 1) throw Error('revision은 1 이상의 정수여야 합니다.');
    if (!line(record.summary)) throw Error('summary는 1~240자의 텍스트여야 합니다.');
    if (!Number.isFinite(timeValue(record.occurredAt))) throw Error('occurredAt에 UTC 또는 시간대 오프셋을 포함하세요.');
    const typeKeys = record.type === 'deployment' ? deploymentKeys : record.type === 'change' ? changeKeys : record.type === 'issue' ? issueKeys : null;
    if (!typeKeys) throw Error('type은 deployment, change, issue 중 하나여야 합니다.');
    for (const field of ['changeIds','issueIds']) {
      if (typeKeys.includes(field) && own(record,field) && !list(record[field])) throw Error(field + '는 원본 ID의 배열이어야 합니다.');
    }
    for (const field of ['deploymentId','rollbackOf','config','version']) {
      if (typeKeys.includes(field) && own(record,field) && !token(record[field])) throw Error(field + ' 값이 올바르지 않습니다.');
    }
    if (record.type === 'deployment') {
      if (!['deploy','rollback'].includes(record.action) || !['success','failed'].includes(record.status) || !token(record.version)) throw Error('배포의 action, status, version을 확인하세요.');
      if ((isState(record) || own(record,'effectiveAt')) && !Number.isFinite(timeValue(record.effectiveAt))) throw Error('effectiveAt에 UTC 또는 시간대 오프셋을 포함하세요.');
    }
    if (record.type === 'change' && !['code','config'].includes(record.target)) throw Error('변경의 target은 code 또는 config여야 합니다.');
    if (record.type === 'issue') {
      if (!['incident','issue'].includes(record.issueKind)) throw Error('이슈의 issueKind를 확인하세요.');
      if ((record.issueKind === 'incident' || own(record,'firstOccurredAt')) && !Number.isFinite(timeValue(record.firstOccurredAt))) throw Error('firstOccurredAt에 UTC 또는 시간대 오프셋을 포함하세요.');
    }
    if (own(record,'sourceAvailable') && typeof record.sourceAvailable !== 'boolean') throw Error('sourceAvailable은 true 또는 false여야 합니다.');
    const clean = {};
    for (const key of [...keys,...typeKeys,...optionalKeys]) {
      if (!own(record,key)) continue;
      const value = record[key];
      clean[key] = Array.isArray(value) ? [...new Set(value)].sort() : /At$/.test(key) ? new Date(timeValue(value)).toISOString() : value;
    }
    return clean;
  }

  function reference(record) {
    return { project:record.project, source:record.source, id:record.id, revision:record.revision };
  }
  function describe(record) {
    return { ...reference(record), type:record.type, summary:record.summary, at:evidenceTime(record) };
  }
  function parseQuestion(value, asOf) {
    const q = value.trim().replace(/\s+/g,' ');
    const change = /직전|변경|바뀌|바뀐|달라/.test(q);
    const state = /버전|설정|적용|상태/.test(q);
    const explicitTimes = [...q.matchAll(/(?:^|[^\d:])(\d{1,2}):(\d{2})(?::(\d{2}))?(?![\d:])/g)];
    const kst = new Date(asOf + 9*3600000).toISOString().slice(11,19);
    if (explicitTimes.some(([,h,m,s])=>Number(h)>23 || Number(m)>59 || (s && Number(s)>59))) return { error:'질문에 적힌 시각을 확인해 주세요.' };
    if (explicitTimes.some(([,h,m,s])=>h.padStart(2,'0')+':'+m+(s?':'+s:'') !== (s?kst:kst.slice(0,5)))) return { error:'질문과 기준 시각이 다릅니다. 시각을 하나로 맞춰 주세요.' };
    if (q.length > 160 || /알림|예측|자동 복구|요약해|삭제|수정해|롤백해|바꿔줘/.test(q) || !(change || state)) return { error:'당시 적용 버전이나 직전 변경을 질문해 주세요.' };
    return { intent: change ? 'changes' : 'state' };
  }

  function createStore() {
    const entries = new Map();
    function importRecords(role, input, collectedAt = new Date().toISOString()) {
      if (!own(roles,role) || !roles[role].canImport) return { status:'ACCESS_DENIED' };
      if (!Array.isArray(input) || input.length === 0 || input.length > 1000) return { status:'INVALID_BATCH', message:'1~1,000개의 기록이 들어 있는 JSON 배열을 입력하세요.' };
      if (!Number.isFinite(timeValue(collectedAt))) return { status:'INVALID_BATCH', message:'수집 시각의 형식을 확인하세요.' };
      const counts = { added:0, duplicate:0, error:0 };
      const rows = input.map((item,index) => {
        try {
          const record = normalize(item);
          if (!allowed(role,record.project)) throw Error('등록 권한이 없는 범위입니다.');
          const key = exactKey(record);
          const existing = entries.get(key);
          const canonical = JSON.stringify(record);
          if (existing && existing.canonical !== canonical) throw Error('같은 원본 ID·개정에 다른 내용이 있습니다.');
          if (existing) {
            counts.duplicate += 1;
            return { row:index+1, reference:reference(record), result:'duplicate', reason:'이미 등록한 원본 개정입니다.' };
          }
          entries.set(key, { record:{ ...record, collectedAt:new Date(timeValue(collectedAt)).toISOString() }, canonical });
          counts.added += 1;
          return { row:index+1, reference:reference(record), result:'added', reason:'등록했습니다.' };
        } catch (error) {
          counts.error += 1;
          return { row:index+1, result:'error', reason:error.message };
        }
      });
      return { status:'OK', counts, rows };
    }

    const permitted = role => [...entries.values()].map(x=>x.record).filter(r=>allowed(role,r.project));
    function scopes(role) {
      const scopes = new Map();
      for (const r of permitted(role)) {
        const key = [r.project,r.service,r.environment].join('/');
        scopes.set(key, { project:r.project, service:r.service, environment:r.environment });
      }
      return [...scopes.values()];
    }
    function latest(records) {
      const chosen = new Map();
      for (const r of records) {
        const key = groupKey(r);
        if (!chosen.has(key) || chosen.get(key).revision < r.revision) chosen.set(key,r);
      }
      return [...chosen.values()];
    }
    function openSource(role, ref) {
      if (!ref || !token(ref.project) || !token(ref.source) || !token(ref.id) || !Number.isSafeInteger(ref.revision) || ref.revision < 1) return { status:'NOT_FOUND' };
      if (!allowed(role,ref.project)) return { status:'ACCESS_DENIED' };
      const r = entries.get(exactKey(ref))?.record;
      if (!r) return { status:'NOT_FOUND' };
      if (r.sourceAvailable === false) return { status:'SOURCE_UNAVAILABLE' };
      const revisions = permitted(role).filter(x=>groupKey(x) === groupKey(r)).map(x=>x.revision).sort((a,b)=>b-a);
      return { status:'OK', source:structuredClone(r), revisions };
    }

    function query(role, input) {
      if (token(input.project) && !allowed(role,input.project)) return { status:'ACCESS_DENIED' };
      const asOf = timeValue(input.asOf);
      if (!['project','service','environment'].every(k=>token(input[k])) || !Number.isFinite(asOf)) return { status:'INVALID_QUERY', message:'프로젝트, 서비스, 환경과 기준 시각을 확인하세요.' };
      const parsed = parseQuestion(String(input.question ?? ''),asOf);
      if (parsed.error) return { status:'INVALID_QUERY', message:parsed.error };
      const scoped = latest(permitted(role)).filter(r=>sameScope(r,input));
      const ordered = scoped.map(record=>({ record, time:timeValue(evidenceTime(record)) })).sort((a,b)=>a.time-b.time || exactKey(a.record).localeCompare(exactKey(b.record)));
      const eligible = ordered.filter(e=>e.time<=asOf);
      const windowEntries = eligible.filter(e=>e.time>=asOf-dayMs);
      const deployments = ordered.filter(e=>isState(e.record));
      const activeAt = deployments.filter(e=>e.time<=asOf).at(-1)?.time;
      const current = deployments.filter(e=>e.time===activeAt).map(e=>e.record);
      const conflicting = new Set(current.map(r=>JSON.stringify([r.version,r.config ?? null]))).size>1;
      const nextAt = deployments.find(e=>e.time>asOf)?.time;
      const active = !conflicting ? current[0] : null;
      const activeState = active ? { version:active.version, config:active.config ?? null, validFrom:new Date(activeAt).toISOString(), validUntil:nextAt===undefined ? null : new Date(nextAt).toISOString(), evidence:describe(active) } : null;
      const incident = windowEntries.map(e=>e.record).filter(r=>r.type==='issue' && r.issueKind==='incident').at(-1);
      const uniqueRef = (kind,id) => {
        const matches = eligible.map(e=>e.record).filter(r=>r.type===kind && r.id===id);
        return matches.length===1 ? matches[0] : null;
      };
      const linkedDeployment = incident?.deploymentId ? uniqueRef('deployment',incident.deploymentId) : null;
      const anchor = linkedDeployment ?? (incident?.deploymentId ? null : active);
      const references = new Map();
      let partial = Boolean(incident?.deploymentId && !linkedDeployment);
      function resolveRefs(owner, field, type, label) {
        for (const id of owner?.[field] ?? []) {
          const referenced = uniqueRef(type,id);
          if (!referenced) { partial = true; continue; }
          const list = references.get(exactKey(referenced)) ?? [];
          list.push({ from:describe(owner), field, label });
          references.set(exactKey(referenced),list);
        }
      }
      resolveRefs(anchor,'changeIds','change','배포 원본의 changeIds');
      resolveRefs(anchor,'issueIds','issue','배포 원본의 issueIds');
      resolveRefs(incident,'changeIds','change','장애 원본의 changeIds');
      const relevantIssueIds = [incident?.id, ...(anchor?.issueIds ?? [])].filter(Boolean);
      for (const {record} of windowEntries) {
        if (record.type !== 'change') continue;
        const linkedIssues = (record.issueIds ?? []).filter(id=>relevantIssueIds.includes(id));
        for (const id of linkedIssues) {
          const issue = uniqueRef('issue',id);
          if (!issue) { partial = true; continue; }
          const links = references.get(exactKey(record)) ?? [];
          links.push({ from:describe(record), field:'issueIds', label:'변경 원본의 issueIds', target:describe(issue) });
          references.set(exactKey(record),links);
        }
      }
      const timeline = windowEntries.map(({record})=>{
        const links = references.get(exactKey(record)) ?? [];
        return { ...describe(record), relation:links.length ? 'direct' : record.type==='change' ? 'near' : 'event', links, isActive:active ? exactKey(record)===exactKey(active) : false };
      });
      const notes = [];
      if (conflicting) notes.push({ code:'CONFLICT', message:'같은 적용 시각에 서로 다른 성공 배포 기록이 있습니다.' });
      else if (!active) notes.push({ code:'NO_APPLIED', message:'이 시각까지 성공한 배포 기록을 찾지 못했습니다.' });
      else if (!active.config) notes.push({ code:'NO_CONFIG', message:'이 배포의 설정 버전을 확인할 수 없습니다.' });
      if (partial) notes.push({ code:'UNRESOLVED', message:'일부 원본 참조를 확인할 수 없습니다. 확인된 근거를 표시합니다.' });
      return {
        status:notes.length ? activeState || timeline.length ? 'PARTIAL' : 'NO_DATA' : 'OK',
        scope:{project:input.project,service:input.service,environment:input.environment},
        asOf:new Date(asOf).toISOString(), windowStart:new Date(asOf-dayMs).toISOString(), intent:parsed.intent,
        state:activeState, anchor:anchor ? describe(anchor) : null, incident:incident ? describe(incident) : null, timeline, notes,
        conflictingEvidence:conflicting ? current.map(describe) : []
      };
    }
    return { importRecords, scopes, query, openSource };
  }

  function seededStore() {
    const store = createStore();
    store.importRecords('admin',initial,stamp('10:30'));
    return store;
  }
  function testBatch(size) {
    return [...initial, ...Array.from({length:size-initial.length},(_,i)=>baseRecord('PERF-'+String(i+1),'change','09:00','성능 시험용 변경 '+String(i+1),{target:'config'}))];
  }
  return { VERSION, scope, date, stamp, timeValue, createStore, seededStore, reference, exactKey,
    samples:{ initial,rollback,privateSample,unavailable,collision }, testBatch };
})();

const InvestigationCases = (() => {
  const cases = [
    { key:'search', service:'search-api', title:'검색 응답 지연', time:'10:20', issue:'I-17', starter:'장애 직전에 무엇이 바뀌었나요?', clue:'배포에 포함된 변경과 시간만 가까운 변경 비교' },
    { key:'checkout', service:'checkout-api', title:'결제 실패 급증', time:'14:22', issue:'I-42', starter:'결제 오류가 늘기 직전에 무엇이 바뀌었나요?', clue:'오류 발생부터 롤백까지 추적' },
    { key:'media', service:'media-api', title:'이미지 미리보기 장애', time:'15:25', issue:'I-51', starter:'15:25에 어떤 버전과 설정이 적용됐나요?', clue:'확인된 배포와 누락된 설정 근거 구분' },
    { key:'webhook', service:'webhook-worker', title:'웹훅 전송 지연', time:'17:32', issue:'I-63', starter:'지연이 어떤 배포와 연결되나요?', clue:'직접 참조가 없을 때 조사 후보 찾기' },
    { key:'billing', service:'billing-job', title:'청구 작업 지연', time:'18:18', issue:'I-71', starter:'D-71의 적용 시각과 수집 시각을 비교해줘', clue:'늦게 수집된 성공 배포와 실패한 재배포 구분' },
    { key:'auth', service:'auth-api', title:'인증 배포 기록 충돌', time:'19:12', issue:'I-81', starter:'19:12에 실제 적용된 버전은 무엇인가요?', clue:'같은 시각의 성공 배포 두 건을 원본에서 대조' }
  ];
  const stamp=Temporal.stamp;
  function record(service,id,time,summary,fields) {
    const type=id.startsWith('D')?'deployment':id.startsWith('I')?'issue':'change';
    const base={...Temporal.scope,service,id,type,revision:1,source:{deployment:'deploy-log',change:'change-log',issue:'issue-log'}[type],occurredAt:stamp(time),summary};
    return {
      ...base,
      ...(type==='deployment'?{action:'deploy',status:'success',...(fields?.status==='failed'?{}:{effectiveAt:stamp(time)})}:
        type==='issue'?{issueKind:'incident',firstOccurredAt:stamp(time)}:{}),
      ...fields
    };
  }
  const records = [
    record('checkout-api','D-40','13:00','결제 서비스 기존 배포',{version:'v2.7',config:'pay-11'}),
    record('checkout-api','C-41','13:48','결제 게이트웨이 재시도 정책 변경',{target:'config'}),
    record('checkout-api','C-42','14:03','결제 요청 서명 검증 코드 수정',{target:'code'}),
    record('checkout-api','C-43','14:08','영수증 출력 문구 변경',{target:'code'}),
    record('checkout-api','D-41','14:10','결제 서비스 신규 배포',{version:'v2.8',config:'pay-12',changeIds:['C-41','C-42']}),
    record('checkout-api','I-42','14:22','카드 결제 실패율이 1%에서 12%로 증가',{deploymentId:'D-41'}),
    record('checkout-api','D-42','14:37','이전 결제 버전으로 롤백',{version:'v2.7',config:'pay-11',action:'rollback',rollbackOf:'D-41'}),
    record('media-api','D-50','14:35','미디어 서비스 기존 배포',{version:'v3.1',config:'media-04'}),
    record('media-api','C-51','15:05','이미지 리사이즈 메모리 한도 변경',{target:'config'}),
    record('media-api','C-52','15:11','미리보기 인코더 변경',{target:'code'}),
    record('media-api','D-51','15:15','미리보기 배포 · 설정 버전 미기록',{version:'v3.2',changeIds:['C-51','C-52','C-59']}),
    record('media-api','I-51','15:25','대형 이미지의 미리보기 요청에서 HTTP 503 발생',{deploymentId:'D-51'}),
    record('webhook-worker','D-60','16:00','웹훅 워커 배포',{version:'v1.9',config:'hook-03'}),
    record('webhook-worker','C-61','17:10','웹훅 전송 큐의 동시성 변경',{target:'config'}),
    record('webhook-worker','C-62','17:20','외부 수신 실패 재시도 코드 수정',{target:'code'}),
    record('webhook-worker','I-63','17:32','외부 웹훅 전송 대기시간이 2분을 초과',{})
  ];
  const billing = [
    record('billing-job','D-70','17:40','청구 작업 기존 배포',{version:'v1.7',config:'bill-08'}),
    record('billing-job','C-71','17:58','청구 작업 배치 크기 설정 변경',{target:'config'}),
    record('billing-job','I-71','18:14','정기 청구 작업 대기열이 20분 이상 누적',{deploymentId:'D-71'}),
    record('billing-job','D-72','18:16','청구 작업 재배포 실패',{version:'v1.9',config:'bill-10',status:'failed'})
  ];
  const delayed = record('billing-job','D-71','18:05','청구 작업 배포 · 원본이 뒤늦게 수집됨',{version:'v1.8',config:'bill-09',changeIds:['C-71']});
  const auth = [
    record('auth-api','D-80','18:50','인증 서비스 기존 배포',{version:'v4.2',config:'auth-20'}),
    record('auth-api','D-81','19:05','인증 배포 기록 · 릴리스 로그',{version:'v4.3',config:'auth-21'}),
    {...record('auth-api','D-82','19:05','인증 배포 기록 · 운영 로그',{version:'v4.4',config:'auth-22'}),source:'ops-deploy-log'},
    record('auth-api','I-81','19:12','인증 요청에서 HTTP 401 응답 비율 증가',{})
  ];
  const imports = [
    {records,collectedAt:stamp('18:05')},
    {records:[...billing,delayed],collectedAt:stamp('18:50')},
    {records:auth,collectedAt:stamp('19:30')}
  ];
  return {cases,records,imports};
})();

const IncidentInvestigator = (() => {
  const key=record=>record && Temporal.exactKey(record);
  const baseline='장애 직전에 무엇이 바뀌었나요?';
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const time=at=>clock.format(new Date(at)).replace(/:00$/,'');
  const phrase=r=>r.summary+'('+r.id+')';
  const distinct=records=>[...new Map(records.filter(Boolean).map(r=>[key(r),r])).values()];
  const scopeFor=incident=>({...Temporal.scope,service:incident.service});
  const read=(store,role,record)=>record ? store.openSource(role,record).source : null;
  function query(store,role,incident,asOf) {
    return store.query(role,{...scopeFor(incident),asOf:Temporal.stamp(asOf),question:baseline});
  }

  function infer(prompt, focus) {
    if (/알림|실행해|삭제|롤백해|바꿔줘|배포해|수정해/.test(prompt)) return 'unknown';
    if (/롤백|복구|되돌/.test(prompt)) return 'rollback';
    if (/수집.{0,8}(시각|시간|언제)|늦게 수집/.test(prompt)) return 'timing';
    if (/충돌|실패한.{0,8}(재)?배포/.test(prompt) && !/원인|왜/.test(prompt)) return 'state';
    if (/\b[DCI]-\d+\b/i.test(prompt) || (focus && /이 (기록|변경|배포|이슈)|그(건|거| 변경| 기록| 배포| 이슈)|왜/.test(prompt))) return 'record';
    if (/확정|원인|왜|책임|때문/.test(prompt)) return 'cause';
    if (/흐름|순서|타임라인|언제부터/.test(prompt)) return 'timeline';
    if (/증상|영향|오류율|실패율|이슈|현상/.test(prompt) && !/배포|버전|직전|변경|설정/.test(prompt)) return 'symptom';
    if (/버전|설정|당시 상태|적용|실행 중/.test(prompt) && !/바뀌|변경|직전/.test(prompt)) return 'state';
    if (/확인해 볼|다음|뭘 확인|어디부터|무엇부터|점검/.test(prompt)) return 'next';
    if (/근거|출처|원본|직전|바뀌|변경|연결|참조|포함|직접|차이|후보|관련/.test(prompt)) return 'changes';
    return 'unknown';
  }

  function answer({store,role,incident,cutoff,prompt,focus}) {
    const explicit=[...prompt.matchAll(/(?:^|[^\d:])(\d{1,2}):(\d{2})(?::(\d{2}))?(?![\d:])/g)];
    if (explicit.length>1) return {text:'먼저 조회할 기준 시각을 하나 알려주세요. 롤백 전후는 “롤백 전후를 비교해줘”로 물어볼 수 있어요.'};
    if (explicit.some(([,h,m,s])=>+h>23 || +m>59 || (s && +s>59))) return {text:'시각을 다시 알려주세요. 예를 들어 10:20처럼 24시간제로 입력하면 조회할 수 있어요.'};
    const [,h,m,s]=explicit[0] || [];
    const asOf=h ? h.padStart(2,'0')+':'+m+(s?':'+s:'') : cutoff;
    const intent=infer(prompt,focus);
    if (intent==='unknown') return {text:'이 사례의 배포 버전, 변경 이력, 장애 로그를 조사할 수 있어요. “그때 어떤 버전이었어?” 또는 “장애 전후 흐름을 보여줘”처럼 물어보세요.'};
    let result=query(store,role,incident,asOf);
    if (!result.timeline) return {text:result.message || '이 범위를 조회할 수 없어요.'};
    let next=asOf;
    let text='';
    let citations=[];
    let remember=focus;
    const direct=result.timeline.filter(e=>e.relation==='direct' && e.type==='change');
    const near=result.timeline.filter(e=>e.relation==='near' && e.type==='change');
    const active=result.state?.evidence;
    const knownIssue=result.incident;
    const issueSource=read(store,role,knownIssue);
    const list=(records,max=3)=>records.slice(0,max).map(phrase).join(', ')+(records.length>max?' 외 '+(records.length-max)+'건':'');
    const stateLabel=value=>value ? value.version+(value.config?' / '+value.config:' · 설정 미확인') : '적용 상태 미확인';

    if (intent==='timing') {
      const id=prompt.match(/\bD-\d+\b/i)?.[0].toUpperCase();
      const record=id ? result.timeline.find(item=>item.id===id && item.type==='deployment') : active;
      const original=read(store,role,record);
      if (!original) text='이 시각까지 열람할 수 있는 배포 원본을 찾지 못했어요. 배포 ID와 조회 기준 시각을 확인해 주세요.';
      else {
        text=original.status==='success'
          ? original.id+'의 실제 적용은 '+time(original.effectiveAt)+' KST, 기록 수집은 '+time(original.collectedAt)+' KST입니다. 지금 확보한 기록으로 당시 적용 버전을 재구성했어요.'
          : original.id+'은 '+time(original.occurredAt)+' KST에 발생한 실패 기록이고, '+time(original.collectedAt)+' KST에 수집됐어요. 성공 적용 시각은 기록돼 있지 않아요.';
        citations=[record];
        remember=record;
      }
    } else if (intent==='record') {
      const id=prompt.match(/\b[DCI]-\d+\b/i)?.[0].toUpperCase() || focus?.id;
      const r=distinct([...result.timeline,result.anchor,result.incident,active]).find(item=>item.id===id);
      if (!r) text=id ? id+' 기록은 이 사례의 조회 범위에서 확인되지 않아요. 다른 시각이나 사례로 바꿔 확인할 수 있어요.' : '어느 기록인지 알려주세요. 답변 아래 근거를 선택하거나 “C-23은 왜 후보야?”처럼 기록 ID를 입력해 보세요.';
      else {
        const original=store.openSource(role,r);
        if (original.status!=='OK') text=r.id+'은 목록에 있지만 원본을 열 수 없어요. 원본 내용을 확인하기 전에는 관계를 단정하기 어려워요.';
        else if (r.relation==='direct') text=r.id+'은 '+time(r.at)+'에 기록된 '+r.summary+'입니다. '+r.links.map(l=>l.from.id+'의 '+l.field).join(', ')+'에서 참조를 확인했어요. 이 관계는 기록 간 연결을 보여줍니다.';
        else if (r.relation==='near') text=r.id+'은 '+time(r.at)+'의 '+r.summary+'입니다. 같은 서비스·환경에서 시각이 가까워 후보에 올렸지만, 배포나 장애 기록에서 직접 참조를 찾지 못했어요. 실제 적용 여부는 배포 원본이나 운영 로그로 더 확인해야 해요.';
        else text=r.id+'은 '+time(r.at)+'의 '+r.summary+' 기록입니다.'+(original.source.deploymentId?' 이 이슈는 '+original.source.deploymentId+'을 참조해요.':'')+(original.source.rollbackOf?' '+original.source.rollbackOf+' 배포를 되돌린 기록이에요.':'');
        citations=distinct([r,...(r.links ?? []).map(link=>link.from),r.relation==='near'?result.anchor:null]);
        remember=r;
      }
    } else if (intent==='rollback') {
      if (!h) result=query(store,role,incident,'23:59:59');
      const roll=result.timeline.filter(r=>r.type==='deployment' && read(store,role,r)?.action==='rollback').at(-1);
      if (!roll) {
        text=(h?asOf+'까지 ':'현재 등록된 기록에서 ')+'성공한 롤백을 찾지 못했어요. 복구 여부를 확인하려면 롤백 기록이 필요합니다.'+(incident.key==='search'?' 데이터 관리자에서 D-03 샘플을 등록해 볼 수 있어요.':'');
        result=query(store,role,incident,asOf);
        citations=[result.state?.evidence,result.incident];
      } else {
        next=h ? asOf : time(roll.at);
        result=query(store,role,incident,next);
        const before=query(store,role,incident,incident.time);
        text=time(roll.at)+'에 '+roll.id+' 롤백이 적용됐어요. 장애 발생 시점 '+incident.time+'에는 '+stateLabel(before.state)+', '+next+'에는 '+stateLabel(result.state)+'입니다. 두 시점의 적용 기록을 함께 확인할 수 있어요.';
        citations=[before.state?.evidence,roll];
        remember=roll;
      }
    } else if (intent==='state') {
      text=asOf+' KST 기준 적용 상태는 '+stateLabel(result.state)+'입니다.'+(result.state?' '+time(result.state.validFrom)+'에 적용된 '+active.id+' 기록에서 확인했어요.':' '+(result.notes[0]?.message || ''));
      if (result.state && !result.state.config) text+=' 배포 원본에 설정 버전이 없어 별도 확인이 필요해요.';
      const failed=/실패|재배포/.test(prompt)?result.timeline.filter(e=>e.type==='deployment' && read(store,role,e)?.status==='failed').at(-1):null;
      if (failed) text+=' '+failed.id+' 기록은 배포 실패로 분류돼 적용 버전 계산에서 제외했어요.';
      if (result.conflictingEvidence.length) text+=' 충돌 원본은 '+result.conflictingEvidence.map(record=>record.id).join(', ')+'입니다.';
      citations=[active,failed,...result.conflictingEvidence];
      remember=active;
    } else if (intent==='symptom') {
      text=knownIssue ? time(knownIssue.at)+'의 '+knownIssue.id+'에서 확인한 증상은 “'+knownIssue.summary+'”입니다.'+(issueSource?.deploymentId?' 이슈 원본에 '+issueSource.deploymentId+' 배포가 참조돼 있어요.':' 이슈 원본에 배포 참조가 없어요.') : asOf+'까지 등록된 장애 이슈를 찾지 못했어요.';
      citations=[knownIssue];
      remember=knownIssue;
    } else if (intent==='timeline') {
      text=result.timeline.length ? '확인된 흐름을 시간순으로 정리했어요. 오른쪽 타임라인에서 각 기록을 열 수 있어요.' : asOf+'까지 표시할 기록이 없어요.';
      citations=[result.anchor,knownIssue,active];
    } else if (intent==='cause' || intent==='next') {
      text='현재 근거로는 원인을 확정하기 어려워요. '+(direct.length?'먼저 배포에 연결된 '+list(direct,2)+'의 변경 내용과 장애 지표가 함께 바뀐 시점을 대조해 보세요.':'장애 시점의 실행 환경 로그와 배포 원본을 대조해 실제 적용된 변경부터 확인해 보세요.')+(near.length?' 시간상 인접한 '+near[0].id+'은 추가 확인이 필요한 후보예요.':'');
      citations=[result.anchor,knownIssue,...direct.slice(0,2),near[0]];
    } else {
      const applied=result.anchor || active;
      if (direct.length) {
        text=(applied?time(applied.at)+'의 '+applied.id+' 배포를 기준으로 봤어요. ':'')+'원본에 명시된 변경은 '+list(direct)+'입니다.'+(near.length?' '+list(near,2)+'은 시간상 인접 후보예요. 원본에서 직접 연결은 확인되지 않았어요.':'');
      } else if (near.length) {
        text='배포나 장애 기록에서 직접 연결된 변경을 확인하지 못했어요. '+list(near)+'은 같은 범위의 시간상 인접 후보입니다.';
      } else text=asOf+'까지 조사 범위에 표시할 변경 기록을 찾지 못했어요.';
      if (knownIssue && !issueSource?.deploymentId) text+=' '+knownIssue.id+'에는 배포 참조가 없어요.';
      if (result.notes.some(n=>n.code==='UNRESOLVED')) text+=' 일부 참조 원본은 등록된 기록에서 찾을 수 없어요.';
      citations=[applied,...direct.slice(0,3),...near.slice(0,2),knownIssue];
    }
    const turns=intent==='timeline' ? result.timeline.slice(-8) : [];
    return {text,citations:distinct(citations),turns,view:intent==='timeline'?'timeline':'graph',result,cutoff:next,focus:remember,intent};
  }

  function graph(store,role,result) {
    if (!result?.timeline) return {lanes:{change:[],deployment:[],issue:[]},edges:[],omitted:0};
    const changes=result.timeline.filter(e=>e.type==='change');
    const direct=changes.filter(e=>e.relation==='direct');
    const near=changes.filter(e=>e.relation!=='direct');
    const candidates=[...direct,...near].slice(0,5);
    const byId=id=>result.timeline.find(r=>r.id===id);
    const rollbacks=result.timeline.filter(e=>e.type==='deployment' && read(store,role,e)?.action==='rollback');
    const failed=result.timeline.filter(e=>e.type==='deployment' && read(store,role,e)?.status==='failed').at(-1);
    const deployed=distinct([result.anchor,result.state?.evidence,...rollbacks.slice(-1),failed,...result.conflictingEvidence]).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
    const issue=result.incident;
    const lanes={change:candidates,deployment:deployed,issue:issue?[issue]:[]};
    const visible=new Set(Object.values(lanes).flat().map(key));
    const edges=[];
    const link=(a,b,kind)=>{if (a && b && key(a)!==key(b) && visible.has(key(a)) && visible.has(key(b))) edges.push({from:key(a),to:key(b),kind});};
    for (const row of candidates) {
      if (row.relation==='direct') {
        for (const edge of row.links) link(row,key(edge.from)===key(row)?edge.target:edge.from,'direct');
      } else link(row,result.anchor,'near');
    }
    const relatedDeployment=read(store,role,issue)?.deploymentId;
    if (relatedDeployment) link(deployed.find(r=>r.id===relatedDeployment),issue,'direct');
    for (const row of rollbacks) link(byId(read(store,role,row)?.rollbackOf),row,'direct');
    return {lanes,edges,omitted:changes.length-candidates.length};
  }

  return {query,answer,graph,time,key};
})();

const SITE_SECTIONS = [{"id": "app-overview", "page": "agent", "anchor": "tg-agent-title", "terms": ["웹사이트", "사이트", "앱 소개", "앱 용도", "사이트 목적", "뭐 하는", "뭘 할 수", "뭐 할 수", "무슨 사이트", "도구 소개", "Temporal GraphRAG", "overview"], "title": "장애가 난 시점, 무엇이 바뀌었을까요?", "text": "운영·개발팀을 위한 조사 에이전트입니다. 흩어진 배포·변경·장애 로그를 연결해 당시 상태와 근거를 확인합니다. 운영 장애 시점에 적용된 버전·설정을 확인하고, 관련 변경과 원본 근거를 비교할 수 있습니다. 현재 웹앱에는 여섯 개 합성 사례가 있습니다."}, {"id": "app-chat", "page": "agent", "anchor": "tg-chat-heading", "terms": ["앱 사용법", "사용법", "사용 방법", "이용 방법", "처음", "시작", "어떻게 쓰", "샘플 시나리오", "질문 보내", "후속 질문", "사용 가이드", "도움말", "how to use"], "title": "조사 에이전트", "text": "상단 샘플 시나리오를 선택한 뒤 조사 에이전트에 질문합니다. 예시 질문 버튼을 누르거나, 직접 입력하고 보내기를 누릅니다. 선택한 사례와 이전 질문을 바탕으로 후속 질문을 이어갈 수 있습니다."}, {"id": "app-graph", "page": "agent", "anchor": "tg-flow-heading", "view": "graph", "terms": ["그래프", "실선", "점선", "연결선", "명시적 연결", "시간상 인접", "노드", "graph"], "title": "근거 흐름", "text": "근거 흐름의 그래프는 변경 후보·배포 및 복구·장애 이슈를 연결합니다. 실선은 기록의 명시적 참조, 점선은 시간상 인접 후보를 표시합니다. 연결만으로 장애 원인이 확정되지는 않습니다."}, {"id": "app-timeline", "page": "agent", "anchor": "tg-flow-heading", "view": "timeline", "title": "타임라인", "terms": ["타임라인", "시간순으로 보는 법", "시간 흐름 화면", "timeline"], "text": "근거 흐름 오른쪽의 타임라인 버튼을 누르면 기준 시각까지의 기록을 시각 순서로 볼 수 있습니다. 행을 누르면 해당 원본 근거를 엽니다."}, {"id": "app-sources", "page": "agent", "anchor": "tg-flow-heading", "title": "원본 근거", "terms": ["원본", "출처", "근거 번호", "근거 버튼", "인용", "로그 열", "어디서 확인", "source panel"], "text": "답변의 원본 근거 번호, 그래프 노드, 타임라인 행을 눌러 원본 패널을 엽니다. 출처·원본 ID·개정·근거 시각·수집 시각과 샘플 JSON을 확인할 수 있습니다."}, {"id": "app-records", "page": "investigate", "anchor": "ti-investigation-title", "terms": ["기록 조회", "조회 메뉴", "조사하기 버튼", "기준 날짜", "조회 화면"], "title": "기록 조회", "text": "기준 시각에 적용된 배포와 관련 변경을 확인합니다. 기록 조회에서 프로젝트, 서비스, 환경, 기준 날짜와 KST 시각을 지정한 뒤 조사하기를 누릅니다. 시각은 HH:MM 또는 HH:MM:SS를 사용합니다."}, {"id": "app-import", "page": "intake", "anchor": "ti-intake-title", "terms": ["가져오기", "가져와", "등록", "json", "업로드", "데이터 관리자", "샘플 파일", "권한", "import"], "title": "기록 가져오기", "text": "공통 JSON으로 변경·배포·이슈 기록을 등록합니다. 샘플 역할을 데이터 관리자로 바꾼 뒤 JSON 배열을 붙여넣거나 JSON 파일을 선택하여 기록 등록을 누릅니다. 가져온 기록은 로컬 데모에서 조회할 수 있습니다."}, {"id": "app-modes", "page": "agent", "anchor": "tg-mode", "title": "답변 모드", "terms": ["답변 모드", "로컬 데모", "openai", "api 키", "api 모드", "키 입력", "오프라인"], "text": "로컬 데모는 내장 조회 규칙과 앱 안내를 사용합니다. OpenAI API 모드는 질문과 필요한 합성 근거 또는 앱 안내 문서를 OpenAI로 보내 답변을 작성합니다. 터미널에 API 키를 설정해야 선택할 수 있습니다."}];
const SiteKnowledge = (() => {
  const question='이 웹사이트는 뭐 하는 사이트야?';
  const product=/웹\s*사이트|사이트|(?:이|지금\s*보는|우리)\s*앱|조사\s*에이전트|이\s*(?:에이전트|서비스|도구)|여기(?:서|에선|에서는)|^(?:너는|넌|너)\s|temporal\s*graphrag/i;
  const capability=/뭘\s*(?:하|할\s*수)|뭐\s*(?:하|할\s*수)|무엇을\s*(?:하|할\s*수)|(?:어떤|무슨)\s*(?:사이트|앱|도구|서비스|기능|용도)|기능(?:이|은|을)?\s*(?:뭐|무엇|알려|소개|설명)|용도|목적|소개|사용\s*(?:법|방법)|어떻게\s*(?:쓰|사용|이용)/;
  const whatIsThis=/^(?:(?:이|지금\s*보는)\s*)?(?:웹\s*사이트|사이트|앱|(?:조사\s*)?에이전트|서비스|도구|여기)(?:는|은|가|이)?\s*뭐(?:야|예요|에요|지)\s*[?!.]*$/;
  const usage=/^(?:사용\s*(?:법|방법)|이용\s*(?:법|방법)|도움말|어떻게\s*(?:써|쓰나요|사용해|사용하나요|사용하는\s*거야))(?:\s*(?:좀|을|를|은|이|가|알려\s*줘(?:요)?|알려\s*주세요|설명해\s*줘|보여\s*줘|뭐(?:야|예요|에요)))*\s*[?!.]*$/;
  const recordOrTime=/\b(?:[CDI]-\d+|[a-z]+-(?:api|worker|job))\b|\d{1,2}:\d{2}/i;
  const uiTopic=/실선|점선|연결선|(?:원본|출처|근거)\s*(?:번호|버튼|패널)|타임라인\s*(?:버튼|탭)|기록\s*(?:가져오기|조회\s*메뉴)|답변\s*모드|로컬\s*데모|API\s*키|JSON\s*(?:파일|배열)/i;
  const how=/어디|어떻|어떡|하는\s*법|무슨\s*뜻|뜻이|차이|알려|열어|가져와|등록/;
  const compact=value=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const byId=new Map(SITE_SECTIONS.map(doc=>[doc.id,doc]));
  const normalized=SITE_SECTIONS.map(doc=>({doc,terms:[...new Set([doc.title,...doc.terms].map(compact))]}));
  const get=id=>byId.get(id);

  function isGuideQuestion(prompt) {
    if (recordOrTime.test(prompt)) return false;
    return usage.test(prompt) || whatIsThis.test(prompt) ||
      (product.test(prompt) && capability.test(prompt)) || (uiTopic.test(prompt) && how.test(prompt));
  }
  function search(prompt, rewrite='') {
    const original=compact(prompt);
    const secondary=compact(rewrite);
    const matches=normalized.map(({doc,terms})=>{
      const score=terms.reduce((sum,term)=>sum+(original.includes(term)?Math.min(term.length,10)*2:
        secondary.includes(term)?Math.min(term.length,10):0),0);
      return {doc,score};
    }).filter(item=>item.score>0).sort((left,right)=>right.score-left.score);
    const docs=matches.slice(0,3).map(({doc})=>doc);
    if (isGuideQuestion(prompt) && docs.length===0) docs.push(get('app-overview'),get('app-chat'));
    if (docs.length===1 && docs[0].id==='app-overview') docs.push(get('app-chat'));
    return docs;
  }
  function localAnswer(prompt) {
    if (!isGuideQuestion(prompt)) return null;
    const docs=search(prompt);
    return {text:docs.map(doc=>doc.text).join('\n\n'),siteSources:docs.map(doc=>doc.id)};
  }
  return {question,isGuideQuestion,search,localAnswer,get};
})();

module.exports = {Temporal, InvestigationCases, IncidentInvestigator, SiteKnowledge};
