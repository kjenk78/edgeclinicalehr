// Financial records must be stored separately from ordinary stock records.
export function inventoryFinancialAccess(me,staff,clinic){
 const admin=me?.kind==="admin";
 const scoped=me?.kind==="staff"&&me.clinic===clinic&&staff?.access?.status!=="Suspended";
 const sub=scoped&&me.role==="Subadministrator";
 const grants=scoped&&Array.isArray(staff?.access?.grants)?staff.access.grants:[];
 const manage=admin||sub||grants.includes("inventoryCostManage");
 return {manage,view:manage||grants.includes("inventoryCostView"),reports:admin||sub||grants.includes("inventoryFinancialReports")};
}
export function acquisitionCost(input,quantity){
 if(input==null||input.purchaseCents==null||input.purchaseCents==="")return null;
 if(!Number.isSafeInteger(quantity)||quantity<=0)throw new Error("Invalid received quantity");
 const parts=[input.purchaseCents,input.shippingCents??0,input.otherCents??0];
 if(parts.some(n=>!Number.isSafeInteger(n)||n<0)||!Number.isSafeInteger(parts.reduce((a,b)=>a+b,0)))throw new Error("Invalid acquisition cost");
 return {purchaseCents:parts[0],shippingCents:parts[1],otherCents:parts[2],totalCents:parts.reduce((a,b)=>a+b,0),quantity};
}
