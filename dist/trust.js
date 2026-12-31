const form=document.querySelector('#review'), result=document.querySelector('#result');
const opened=Date.now();
document.querySelectorAll('[data-topic]').forEach(link=>link.addEventListener('click',()=>{
  if(!form.hidden) form.elements.topic.value=link.dataset.topic;
}));
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button');
  if(button.disabled) return;
  const data=Object.fromEntries(new FormData(form));
  data.elapsed=Date.now()-opened;
  if(data.elapsed<2500){result.textContent='Please review your contact details and try again in a moment.';return;}
  button.disabled=true;
  result.textContent='Sending request…';
  try{
    const response=await fetch('/api/trust-request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),credentials:'omit',signal:AbortSignal.timeout(20000)});
    if(!response.ok||!(await response.json()).ok)throw Error();
    form.reset();form.hidden=true;
    result.textContent='Request sent for review. No document access has been granted.';
  }catch{
    result.textContent='We could not confirm delivery. Please contact support using the email below.';
  }finally{button.disabled=false;}
});
form.hidden=false;