// Clearinghouse routing preflight only. No network transport or credentials.
export const versions=Object.freeze({"837P":"005010X222A1","837I":"005010X223A2","835":"005010X221A1","999":"005010X231A1","277CA":"005010X214","270/271":"005010X279A1","276/277":"005010X212"});
export const profiles=Object.freeze({
 availity:Object.freeze({transport:["manual","sftp"],outbox:"SendFiles",inbox:"ReceiveFiles",reports:["ACK","TA1","999","IBR","IBRP","EBR","DPR","ERA"]}),
 inovalon:Object.freeze({transport:["api","batch"],outbox:null,inbox:null,reports:[]}),
 claimmd:Object.freeze({transport:["api","sftp","manual"],outbox:null,inbox:null,reports:["claim acknowledgments","payer status responses","835"]})
});
export function routingPreflight(claim,config){
 const errors=[];
 const p=Object.hasOwn(profiles,config?.vendor)?profiles[config.vendor]:null;
 if(!p)errors.push("vendor");
 if(!p?.transport.includes(config?.transport))errors.push("transport");
 if(config?.environment!=="test")errors.push("test environment required");
 if(!claim?.clinicId||claim.clinicId!==config?.clinicId)errors.push("clinic scope");
 const transaction=claim?.kind==="professional"?"837P":claim?.kind==="institutional"?"837I":null;
 if(!transaction)errors.push("claim kind");
 const route=Array.isArray(config?.routes)?config.routes.find(r=>r&&r.internalPayerId===claim?.coverage?.payerId&&r.transaction===transaction):null;
 if(!route||typeof route.externalPayerId!=="string"||!route.externalPayerId.trim()||route.enrollmentVerified!==true)errors.push("verified payer route");
 if(typeof config?.submitterId!=="string"||!config.submitterId.trim())errors.push("submitter ID");
 return {transaction,version:versions[transaction]??null,errors,configurationReady:errors.length===0,transmittable:false};
}
