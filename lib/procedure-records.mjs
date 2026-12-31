import {isDeepStrictEqual as equal} from "node:util";
import Aesthetic from "../dist/aesthetic-record.cjs";
import IV from "../dist/iv-record.cjs";
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e};
const locked=n=>!!(n&&(n.providerSignature||n.signedBody||["Pending review","Signed","Returned"].includes(n.status)));
const provider=u=>u&&(["Clinician","Supervisor"].includes(u.role)||u.role==="Subadministrator"&&u.isProvider===true)&&(u.access?.status||"Active")!=="Suspended";
export async function guardAesthetic(next,prev,read){
  if(!Aesthetic.is(next)&&!Aesthetic.is(prev))return;
  if(!next.aesthetics||next.type!==Aesthetic.TYPE||!next.brief)fail("A Medical aesthetics encounter must retain its procedure record.");
  if(locked(prev)&&locked(next)){
    if(!equal(next.aesthetics,prev.aesthetics)||!equal(next.signedBody,prev.signedBody))fail("Signed aesthetics content is read-only. Use an addendum or authorized unlock.",403);
    return;
  }
  {
    const err=Aesthetic.validate(next.aesthetics,locked(next));if(err)fail(err);
    if(locked(next)&&(!next.signedBody||!equal(next.signedBody.aesthetics,next.aesthetics)||typeof next.signedBody.body!=="string"))fail("The signed aesthetics snapshot must contain the complete treatment record.");
    for(const p of next.aesthetics.products){
      if(!p.inventoryRef)continue;
      const same=prev?.aesthetics?.products?.find(x=>x.id===p.id&&x.inventoryRef===p.inventoryRef&&x.name===p.name&&x.lot===p.lot&&x.expiry===p.expiry);
      if(same)continue;
      const lot=await read("stockLots",p.inventoryRef),item=lot&&await read("stockItems",lot.item.item);
      if(!lot||lot.clinic!==next.clinic||!item||item.clinic!==next.clinic||lot.item.number!==p.lot||lot.item.expiry!==p.expiry||item.item.name!==p.name)fail("Selected inventory lot does not match the clinic and documented product.",403);
    }
  }
}
// `self` is the clinician record an organization administrator marked "This clinician is me" in this clinic.
export async function guardIV(next,prev,me,read,now,self=null){
  if(!next?.ivTherapy&&!prev?.ivTherapy)return;
  if(!next?.ivTherapy||prev&&!prev.ivTherapy)fail("IV administration records cannot be converted or overwritten.",403);
  if(prev&&equal(next,prev))return;
  const linked=me.kind==="admin"&&self&&provider(self)?{clinic:self.clinic,item:self}:null,a=linked||me.kind==="staff"&&me.recordId&&await read("staff",me.recordId),meId=linked?self.id:me.recordId;
  if(!a||a.clinic!==next.clinic||!linked&&(me.clinic!==next.clinic||a.item.role!==me.role)||!(a.item.role==="Nurse"||provider(a.item))||(a.item.access?.status||"Active")==="Suspended")fail("An authorized nursing or provider account in this clinic is required.",403);
  if(prev){
    if(!equal({...next,cosign:prev.cosign},prev)||prev.cosign?.status!=="Pending"||next.cosign?.status!=="Co-signed"||prev.cosign.providerId!==meId||!provider(a.item))fail("Signed IV administration content is read-only; only the assigned provider can co-sign.",403);
    next.cosign={...prev.cosign,status:"Co-signed",by:meId,byName:a.item.name,at:now};
    return;
  }
  if(!String(next.id).startsWith("iv-")||next.ivTherapy.attested!==true)fail("An IV documentation attestation is required.");
  const err=IV.validate(next.ivTherapy);if(err)fail(err);
  const p=await read("patients",next.patient),ordered=await read("staff",next.ivTherapy.orderingProviderId);
  if(!p||p.clinic!==next.clinic||!ordered||ordered.clinic!==next.clinic||!provider(ordered.item))fail("Patient and ordering/reviewing provider must belong to the clinic.",403);
  if(!IV.validDate(next.date)||next.ivTherapy.startDate&&next.date!==next.ivTherapy.startDate)fail("IV administration date is invalid.");
  const r=next.ivTherapy,needs=a.item.role==="Nurse"||a.item.id!==ordered.item.id;
  next.nurseId=meId;next.nurseName=a.item.name;next.at=now;
  next.ivTherapy={...r,orderingProviderName:ordered.item.name,authorRole:a.item.role==="Subadministrator"?"Clinician":a.item.role};
  next.medication=r.type;next.dose=[r.actualVolume,r.additives.map(x=>x.name).join(", ")].filter(Boolean).join(" · ").slice(0,120);next.route="IV";next.site=r.site;next.time=r.start||"";
  next.cosign=needs?{status:"Pending",providerId:ordered.item.id,providerName:ordered.item.name,requestedAt:now}:{status:"Not requested"};
}
