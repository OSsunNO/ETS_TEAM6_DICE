const {IncidentInvestigator} = require('./temporal-core.cjs');
const key=IncidentInvestigator.key;

function selectEvidence(store,role,result,prompt,focus,detail) {
  const timeline=result.timeline;
  const limit=detail==='timeline'?10:5;
  const byKey=new Map(timeline.map(ref=>[key(ref),ref]));
  const graph=IncidentInvestigator.graph(store,role,result);
  const edgeKey=(from,to)=>[from,to].sort().join('|');
  const direct=graph.edges.filter(edge=>edge.kind==='direct');
  const seenEdges=new Set(direct.map(edge=>edgeKey(edge.from,edge.to)));
  for (const row of timeline) {
    for (const link of row.links) {
      const from=key(link.from);
      const to=key(link.target ?? row);
      const pair=edgeKey(from,to);
      if (from===to || seenEdges.has(pair)) continue;
      seenEdges.add(pair);
      direct.push({from,to,kind:'direct'});
    }
  }
  const anchor=key(result.anchor);
  const anchorTime=Date.parse(result.anchor?.at ?? result.asOf);
  const nearby=timeline.filter(ref=>ref.type==='change' && ref.relation==='near')
    .sort((left,right)=>Math.abs(Date.parse(left.at)-anchorTime)-Math.abs(Date.parse(right.at)-anchorTime));
  const nearEdges=anchor?nearby.filter(ref=>!seenEdges.has(edgeKey(key(ref),anchor)))
    .map(ref=>({from:key(ref),to:anchor,kind:'near'})):[];
  const adjacent=new Map();
  for (const edge of direct) {
    for (const [from,to] of [[edge.from,edge.to],[edge.to,edge.from]]) {
      if (!byKey.has(from) || !byKey.has(to)) continue;
      if (!adjacent.has(from)) adjacent.set(from,[]);
      adjacent.get(from).push(byKey.get(to));
    }
  }
  const chosen=new Set();
  function add(ref) {
    const id=key(ref);
    if (chosen.size<limit && byKey.has(id)) chosen.add(id);
  }
  const ids=new Set([...prompt.matchAll(/\b[CDI]-\d+\b/gi)].map(([id])=>id.toUpperCase()));
  const requested=timeline.filter(ref=>ids.has(ref.id));
  requested.forEach(add);
  if (requested.length===0) add(focus);
  const stateSeeds=[result.state?.evidence,...result.conflictingEvidence,result.anchor,result.incident];
  stateSeeds.forEach(add);
  const otherDeployments=graph.lanes.deployment.filter(ref=>!chosen.has(key(ref)));
  if (/시간상\s*인접|시간만\s*가까|시간이\s*가까|점선/.test(prompt)) nearby.forEach(add);
  otherDeployments.forEach(add);

  let frontier=[...chosen];
  for (let hop=0;hop<2 && frontier.length && chosen.size<limit;hop++) {
    const next=[];
    for (const id of frontier) {
      for (const neighbor of adjacent.get(id) ?? []) {
        const neighborId=key(neighbor);
        if (chosen.has(neighborId)) continue;
        add(neighbor);
        if (chosen.has(neighborId)) next.push(neighborId);
      }
    }
    frontier=next;
  }
  nearby.forEach(add);
  graph.lanes.change.forEach(add);
  if (detail==='timeline') timeline.slice().reverse().forEach(add);

  return {
    refs:timeline.filter(ref=>chosen.has(key(ref))),
    relations:[...direct,...nearEdges].filter(edge=>chosen.has(edge.from) && chosen.has(edge.to)),
    eligible:timeline.length
  };
}

module.exports={selectEvidence};
