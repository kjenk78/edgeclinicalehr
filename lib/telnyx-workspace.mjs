// Apply with the other server-side workspace extensions. Never embed credentials.
export function telnyxWorkspace(source) {
  return source.replace('SignalWire messaging','SMS messaging')
    .replace('Recent SignalWire delivery','Recent SMS delivery')
    .replace('No outgoing SignalWire messages.','No outgoing messages.')
    .replace('For SignalWire, use','For Telnyx or SignalWire, use')
    .replace('btn("Send test text","smstest"', 'btn(st.info?.telnyxStaffOnly?(st.info.testConfigured?"Send Telnyx staff test":"Telnyx test setup incomplete"):"Send test text","smstest"')
    .replace('st.info?.pilot?',`st.info?.provider==="Telnyx"?'<p><b>Telnyx</b> · '+esc(st.info.mode)+' '+esc(st.info.from)+'</p><p class="muted">'+(st.info.testConfigured?'Staff test number configured.':'Awaiting secure test setup.')+' '+(st.info.liveReady?'Patient sending enabled.':'Patient sending disabled.')+' Carrier approval must be checked in Telnyx.</p><p>Standard webhook URL</p><code style="overflow-wrap:anywhere">https://edgeclinicalehr.com/api/sms/telnyx/webhook</code><p class="muted">Leave failover and MM7 fields blank. Review incoming replies before resuming texts.</p>':st.info?.pilot?`)
    .replace('st.info.configured?', 'st.info.provider==="Telnyx"&&!st.info.configured?"Telnyx setup":st.info.configured?');
}
