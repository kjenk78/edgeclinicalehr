const topics=new Set(['Security and privacy review','Business Associate Agreement','Master Subscription Agreement','Backup and recovery procedures','Access controls and audit history']);
export function reviewRequest(data,configured){
  if(!configured)return null;
  if(!topics.has(data?.topic)||data.website||!Number.isFinite(data.elapsed)||data.elapsed<2500)return null;
  const {name,email,organization,topic,elapsed}=data;
  if([name,email,organization].some(x=>typeof x!=='string'||!x.trim()||/[\r\n\x00-\x1f\x7f]/.test(x)))return null;
  if(name.length>120||organization.length>160||email.length>254||!/^\S+@[^@\s]+\.[^@\s]+$/.test(email))return null;
  return {name,email,organization,topic:'Trust Center',elapsed,message:'Request for review: '+topic+'. Verify the requester and organization before sharing any documentation.'};
}