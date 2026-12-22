// Pure pricing rules shared by the workspace and tests. Amounts are integer cents.
export function configuredMedicationRate(rates,event){
 if(!Array.isArray(rates)||!event||event.void)return null;
 const norm=x=>String(x??"").trim().toLowerCase();
 const name=norm(event.name),unit=norm(event.unit),qty=Number(event.quantity);
 const dose=/^(\d+(?:\.\d+)?)\s*mg\b/i.exec(String(event.dose??"").trim());
 const mg=dose?Number(dose[1]):null;
 const matches=rates.filter(r=>r.active!==false&&norm(r.medication)===name&&Number.isSafeInteger(r.amountCents)&&r.amountCents>=0&&(!r.effectiveDate||r.effectiveDate<=event.date)&&(
 event.kind==="administration"?r.unit==="injection"&&(r.value===1):event.kind==="dispense"&&(
 r.unit==="weekly-dose-mg-monthly-supply"&&/^(package|packet|pack|kit|box)s?$/.test(unit)&&qty===1&&mg===r.value||
 r.unit==="tablets"&&/^(tablet|tab|capsule|cap)s?$/.test(unit)&&qty===r.value||
 r.unit==="stock-quantity"&&norm(r.stockUnit)===unit&&qty===r.value)));
 if(matches.length!==1)return null;
 return {...matches[0]};
}
