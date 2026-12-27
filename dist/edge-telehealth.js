"use strict";
// LiveKit pilot: only the authenticated appointment-specific server endpoint
// supplies credentials. No PHI, token or media is persisted in browser storage.
window.EdgeVideo=(()=>{
  let current=null,sdkPromise=null;
  class VideoMessage extends Error {}
  // A direct visit-link page supplies its own api(action,confirm); signed-in pages use EdgeAuth.
  const call=(action,appointment,confirm=false)=>current?.api?current.api(action,confirm):EdgeAuth.api("/api/telehealth/"+action,{method:"POST",body:JSON.stringify({appointment,confirm})});
  function sdk(){
    if(window.LivekitClient)return Promise.resolve(window.LivekitClient);
    if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{
      const s=document.createElement("script");
      s.src="/vendor/livekit-client.umd.js";s.async=true;
      s.onload=()=>window.LivekitClient?resolve(window.LivekitClient):reject(new VideoMessage("Video client is unavailable."));
      s.onerror=()=>reject(new VideoMessage("Video client is not installed in this revision."));
      document.head.append(s);
    }).catch(e=>{sdkPromise=null;throw e});
    return sdkPromise;
  }
  function live(s){return current===s&&s.valid()&&(s.api?true:EdgeAuth.isSignedIn())}
  const set=(s,message)=>{if(current===s)s.root.querySelector("[data-video-status]").textContent=message};
  const show=(s,selector,visible)=>{const e=s.root.querySelector(selector);if(e)e.hidden=!visible};
  function stopTracks(s){
    const room=s.room;s.room=null;
    if(room){
      for(const p of room.localParticipant?.trackPublications?.values()||[]){try{p.track?.stop()}catch{}}
      try{Promise.resolve(room.disconnect()).catch(()=>{})}catch{}
    }
    for(const el of s.root.querySelectorAll("video,audio")){el.srcObject=null;el.remove()}
  }
  function dispose(s=current,notify=false){
    if(!s)return;
    s.closed=true;clearTimeout(s.waitTimer);clearInterval(s.poll);stopTracks(s);s.root.remove();
    if(current===s){current=null;if(notify)s.change()}
  }
  function sync(){if(current&&!live(current))dispose(current,false)}
  function mount(){sync();const host=document.getElementById("edgeLiveVideoHost");if(current&&host&&current.root.parentElement!==host)host.append(current.root)}
  function media(s,track,remote){
    if(!live(s))return;
    if(!remote&&track.kind!=="video")return;
    if(!["video","audio"].includes(track.kind))return;
    const dest=s.root.querySelector(remote?"[data-video-remote]":"[data-video-local]"),element=track.attach();
    element.autoplay=true;element.playsInline=true;element.muted=!remote;element.className="edge-video-media";
    dest.append(element);label(dest);element.play?.().catch(()=>{if(remote)show(s,"[data-video-audio]",true)});
  }
  function label(dest){const t=dest.querySelector(":scope>span");if(t)t.hidden=!!dest.querySelector("video")}
  async function attach(s){
    if(!live(s)||s.busy||s.room)return;
    clearTimeout(s.waitTimer);
    if(!s.root.querySelector("[data-video-confirm]").checked){set(s,"Tick the box to confirm you are in a private place and agree to the video visit.");return}
    s.busy=true;s.root.querySelector("[data-video-connect]").disabled=true;
    try{
      set(s,"Checking appointment access…");
      const ready=await call("status",s.appointment);
      if(!live(s))return;
      if(ready.status==="closed")throw new VideoMessage("This appointment's video room is no longer available.");
      if(s.role==="patient"&&ready.status!=="ready"){
        set(s,"Waiting for your clinician to open the room. We'll check again automatically; keep this window open.");
        if((s.waitAttempts=(s.waitAttempts||0)+1)<=30)s.waitTimer=setTimeout(()=>attach(s),20000);
        else set(s,"Still waiting. Select Join video visit to check again or contact the clinic.");
        return;
      }
      s.waitAttempts=0;
      const LK=await sdk();if(!live(s))return;
      const info=await call(s.role==="clinician"?"start":"join",s.appointment,true);
      if(!live(s))return;
      if(s.role==="clinician")s.opened=true;
      const room=new LK.Room({adaptiveStream:true,dynacast:true});s.room=room;
      room.on(LK.RoomEvent.TrackSubscribed,track=>media(s,track,true));
      room.on(LK.RoomEvent.TrackUnsubscribed,track=>track.detach().forEach(e=>{const d=e.parentElement;e.remove();if(d)label(d)}));
      room.on(LK.RoomEvent.LocalTrackPublished,pub=>pub.track&&media(s,pub.track,false));
      room.on(LK.RoomEvent.LocalTrackUnpublished,pub=>pub.track?.detach().forEach(e=>{const d=e.parentElement;e.remove();if(d)label(d)}));
      room.on(LK.RoomEvent.ParticipantConnected,()=>set(s,"Other participant connected."));
      room.on(LK.RoomEvent.ParticipantDisconnected,()=>set(s,"Other participant left."));
      room.on(LK.RoomEvent.Reconnecting,()=>set(s,"Reconnecting…"));
      room.on(LK.RoomEvent.Reconnected,()=>set(s,"Room connection restored."));
      room.on(LK.RoomEvent.Disconnected,()=>{
        if(current!==s||s.room!==room)return;
        clearInterval(s.poll);stopTracks(s);
        set(s,"Disconnected. Rejoin if the room is still available.");show(s,"[data-video-preflight]",true);show(s,"[data-video-controls]",false);
      });
      set(s,"Connecting to the video visit…");
      await room.connect(info.url,info.token,{autoSubscribe:true});
      // Abort stale connection attempts even if the operator navigated away.
      if(!live(s)){room.disconnect();return}
      set(s,room.remoteParticipants.size?"Connected to other participant.":"Connected — waiting for other participant.");
      show(s,"[data-video-preflight]",false);show(s,"[data-video-controls]",true);
      s.root.querySelector("[data-video-camera]").textContent="Camera on";s.root.querySelector("[data-video-mic]").textContent="Unmute";for(const a of s.root.querySelectorAll("[aria-pressed]"))a.setAttribute("aria-pressed","false");
      show(s,"[data-video-end]",s.role==="clinician");
      // Explicit camera/mic controls: joining never automatically enables them.
      s.poll=setInterval(async()=>{
        if(s.checking)return;
        if(!live(s)){dispose(s);return}
        s.checking=true;
        try{await call("check",s.appointment);if(!live(s))dispose(s)}
        catch{
          if(current===s){clearInterval(s.poll);stopTracks(s);set(s,"Access changed or the room closed. Media disconnected.");show(s,"[data-video-preflight]",true);show(s,"[data-video-controls]",false);}
        }finally{s.checking=false}
      },10000);
    }catch(e){
      if(current===s){stopTracks(s);set(s,e.status===503?"Video visits are not set up for this clinic, or the video service is unavailable.":(e instanceof VideoMessage||Number.isInteger(e.status)?String(e.message).slice(0,200):"Unable to connect to the video service."));if(e.status===402&&/^\/pay#[A-Za-z0-9_-]{24,100}$/.test(e.pay||"")){const l=document.createElement("a");l.href=e.pay;l.target="_blank";l.rel="noopener";l.textContent=" Open the payment page";s.root.querySelector("[data-video-status]").append(l)}show(s,"[data-video-preflight]",true);show(s,"[data-video-controls]",false);show(s,"[data-video-end]",s.opened)}
    }finally{if(current===s){s.busy=false;s.root.querySelector("[data-video-connect]").disabled=false}}
  }
  async function toggle(s,camera){
    if(!live(s)||!s.room||s.toggling)return;
    const room=s.room,p=room.localParticipant,b=s.root.querySelector(camera?"[data-video-camera]":"[data-video-mic]");
    s.toggling=true;b.disabled=true;
    try{
      const on=camera?!p.isCameraEnabled:!p.isMicrophoneEnabled;
      if(camera)await p.setCameraEnabled(on);else await p.setMicrophoneEnabled(on);
      if(!live(s)||s.room!==room){for(const t of p.trackPublications.values())t.track?.stop();room.disconnect();return}
      b.textContent=camera?(on?"Camera off":"Camera on"):(on?"Mute":"Unmute");
      b.setAttribute("aria-pressed",String(on));
    }catch{set(s,"Device permission or connection unavailable. Check your browser settings.")}
    finally{s.toggling=false;b.disabled=false}
  }
  async function end(s){
    if(current!==s||s.ending)return;
    s.ending=true;clearTimeout(s.waitTimer);clearInterval(s.poll);stopTracks(s);
    if(s.role==="clinician"&&s.opened){
      try{await call("end",s.appointment)}
      catch{if(current===s){set(s,"Media disconnected locally. Server room closure could not be confirmed. Retry End visit.");s.ending=false;return}}
    }
    dispose(s,true);s.notify("Disconnected. Your encounter remains unchanged.");
  }
  function open(opts){
    if(current){if(current.appointment===opts.appointment)return;dispose(current)}
    const root=document.createElement("aside");root.className="th-panel edge-video-panel";root.setAttribute("aria-label","EdgeClinical video visit");
    root.innerHTML='<div class="th-panel-top"><div><strong>EdgeClinical Telehealth</strong><small>Private video visit</small></div></div>'+
      
      '<div class="edge-video-remote" data-video-remote><span>Remote participant</span></div>'+
      '<div class="edge-video-local" data-video-local><span>Your camera (off until enabled)</span></div>'+
      '<p class="th-explainer" role="status" aria-live="polite" data-video-status>Ready to check access.</p>'+
      '<div data-video-preflight><label class="check"><input type="checkbox" data-video-confirm> I am in a private place and agree to this video visit.</label><button type="button" class="btn primary" data-video-connect>'+ (opts.role==="clinician"?"Start video visit":"Join video visit")+'</button></div>'+
      '<div class="th-controls" data-video-controls hidden><button type="button" class="btn small" data-video-camera aria-pressed="false">Camera on</button><button type="button" class="btn small" data-video-mic aria-pressed="false">Unmute</button><button type="button" class="btn small" data-video-audio hidden>Enable sound</button></div>'+
      '<div class="th-controls"><button type="button" class="btn small danger" data-video-end hidden>End visit</button><button type="button" class="btn small" data-video-leave>Leave panel</button></div>'+
      '<p class="th-explainer">This visit is not recorded. Video is encrypted in transit.</p>';
    const s={...opts,root,room:null,busy:false,opened:false};current=s;
    root.querySelector("[data-video-connect]").onclick=()=>attach(s);
    root.querySelector("[data-video-camera]").onclick=()=>toggle(s,true);
    root.querySelector("[data-video-mic]").onclick=()=>toggle(s,false);
    root.querySelector("[data-video-audio]").onclick=()=>s.room?.startAudio().then(()=>show(s,"[data-video-audio]",false)).catch(()=>set(s,"Sound unavailable."));
    root.querySelector("[data-video-end]").onclick=()=>end(s);
    root.querySelector("[data-video-leave]").onclick=()=>end(s);
    show(s,"[data-video-end]",false);opts.change();mount();
  }
  window.addEventListener("pagehide",()=>dispose(current));
  return {open,sync,mount,active:()=>!!current,appointment:()=>current?.appointment||""};
})();
