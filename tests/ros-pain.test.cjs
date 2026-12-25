const test=require('node:test');
const assert=require('node:assert/strict');
const PN=require('../dist/psych-note.js');
const items=tpl=>PN.TEMPLATES[tpl].sections.flatMap(s=>s.items);
test('every ROS template offers Pain right after Constitutional',()=>{
  const wm=PN.render({tpl:'wminit',fam:'weight',v:{}},{ros:true},{part:'S',only:['ros']});
  assert.ok(wm.indexOf('data-wm-ros-system="con"')<wm.indexOf('data-wm-ros-system="pain"'));
  assert.ok(wm.indexOf('data-wm-ros-system="pain"')<wm.indexOf('data-wm-ros-system="cv"'));
  assert.match(PN.render({tpl:'wmfu',fam:'weight',v:{}},{ros:true},{part:'S',only:['ros']}),/psy_wmros_pain_current_pain/);
  assert.deepEqual(items('pcinit').find(i=>i[1]==='rPain')[3],['Negative as assessed','Pain present','Not assessed']);
  const fu=items('fu').find(i=>i[1]==='ros')[3];assert.equal(fu[fu.indexOf('Constitutional')+1],'Pain');
  const pc=items('pcfu').find(i=>i[1]==='rosPos')[3];assert.equal(pc[pc.indexOf('Weight change')+1],'Pain');
});
test('endorsed pain prints in the ROS narrative',()=>{
  const t=PN.text({tpl:'wminit',fam:'weight',v:{wmRos:{pain_current_pain:'endorsed'}}},'S',{only:['ros']});
  assert.match(t,/Pain: Endorses current pain\./);
});
