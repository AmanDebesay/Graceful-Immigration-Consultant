// Case timeline: move a case to any stage in one click (e.g. it was already submitted to IRCC before the file was opened
// here), and add the RCIC's own stages (AOR received, biometrics done, medical passed…) between the standard ones.
import { db, esc, modal, confirmBox, toast, today, fmtDate } from './core.js';
import { CASE_STATUS } from './crm.js';

export const FLOW = ['open', 'in_progress', 'submitted', 'decision_pending'];
export const ENDS = ['approved', 'refused', 'withdrawn', 'closed'];
const LABEL = Object.fromEntries(CASE_STATUS);
const PRESETS = ['Acknowledgement of receipt (AOR)', 'Biometrics instruction letter received', 'Biometrics done', 'Medical exam requested', 'Medical exam done',
  'Eligibility review started', 'Background check started', 'Additional documents requested', 'Additional documents sent', 'Procedural fairness letter received',
  'Interview scheduled', 'Interview done', 'Passport request', 'Passport sent', 'Final decision made', 'COPR / visa received', 'Landed / arrived in Canada',
  'Sponsor approved (first stage)', 'Application transferred to visa office', 'Hearing scheduled'];
const changed = () => window.dispatchEvent(new Event('crm-changed'));

/** Move the case to a stage. Asks only what that stage needs (date submitted and IRCC number, or decision date). */
export function setStage(c, status) {
  const end = ENDS.includes(status) || status === 'end';
  const sub = status === 'submitted' || (FLOW.indexOf(status) > FLOW.indexOf('submitted') && !c.submitted_on);
  modal({
    title: end ? 'Final decision' : `Move the case to “${LABEL[status]}”`, icon: 'pulse',
    sub: 'Earlier steps are marked done. Nothing is sent to the client or IRCC.',
    body: `<div class="nf">
      ${end ? `<div class="field"><label>Outcome</label><select class="input" id="sEnd">${ENDS.map((s) => `<option value="${s}" ${s === c.status ? 'selected' : ''}>${esc(LABEL[s])}</option>`).join('')}</select></div>` : ''}
      ${sub || end ? `<div class="row-2"><div class="field"><label>Submitted to IRCC on</label><input class="input" type="date" id="sSo" value="${c.submitted_on || (sub ? today() : '')}"></div>
        <div class="field"><label>IRCC application / file no.</label><input class="input" id="sFn" value="${esc(c.ircc_file_number || '')}" autocomplete="off" placeholder="If you have it"></div></div>` : ''}
      ${end ? `<div class="field"><label>Decision on</label><input class="input" type="date" id="sDo" value="${c.decision_on || today()}"></div>` : ''}
      ${FLOW.indexOf(status) >= 0 && FLOW.indexOf(status) < FLOW.indexOf(c.status) ? '<div class="alert info">This moves the case back to an earlier stage.</div>' : ''}</div>`,
    actions: [{ label: 'Cancel' }, { label: 'Save stage', cls: 'btn-primary', onClick: async (m) => {
      const v = (q) => m.querySelector(q)?.value;
      const row = { status: end ? v('#sEnd') : status };
      if (m.querySelector('#sSo')) { row.submitted_on = v('#sSo') || null; row.ircc_file_number = v('#sFn').trim() || null; }
      if (m.querySelector('#sDo')) row.decision_on = v('#sDo') || null;
      if (row.status === 'submitted' && !row.submitted_on) throw new Error('Enter the date it was submitted to IRCC.');
      if (['refused', 'withdrawn', 'closed'].includes(row.status) && row.status !== c.status
        && !(await confirmBox(`Mark the case as ${LABEL[row.status]}?`, 'This ends the case: it leaves the active cases list. You can change the stage back later.', 'Yes', true))) return false;
      const { error } = await db.from('cases').update(row).eq('id', c.id);
      if (error) throw error;
      toast(`Stage: ${LABEL[row.status]}`); changed();
      if (row.status === 'approved' && c.status !== 'approved') import('./fx.js').then((f) => f.confetti({ message: 'Approved! Congratulations 🎉' })).catch(() => {});
    } }],
  });
}

/** Add or change one of the RCIC's own stages. */
export function editMilestone(c, m0 = null) {
  const list = Array.isArray(c.milestones) ? c.milestones : [];
  const m1 = m0 || { id: crypto.randomUUID(), label: '', after: FLOW.includes(c.status) ? c.status : 'submitted', date: today(), done: true };
  const save = async (next) => {
    const { error } = await db.from('cases').update({ milestones: next }).eq('id', c.id);
    if (error) throw error;
    changed();
  };
  modal({
    title: m0 ? 'Change stage' : 'Add your own stage', icon: 'flag',
    sub: 'Shows on the case timeline, e.g. “AOR received” or “Biometrics done”.',
    body: `<div class="nf">
      <div class="field"><label>Stage</label><input class="input" id="mL" list="mPre" value="${esc(m1.label)}" placeholder="Type or pick one" maxlength="80"><datalist id="mPre">${PRESETS.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></div>
      <div class="row-2"><div class="field"><label>Comes after</label><select class="input" id="mA">${FLOW.map((s) => `<option value="${s}" ${s === m1.after ? 'selected' : ''}>${esc(LABEL[s])}</option>`).join('')}</select></div>
        <div class="field"><label>Date</label><input class="input" type="date" id="mD" value="${m1.date || ''}"></div></div>
      <label class="check"><input type="checkbox" id="mOk" ${m1.done ? 'checked' : ''}><span>Done (untick if it is still to come)</span></label></div>`,
    actions: [...(m0 ? [{ label: 'Delete', cls: 'btn-danger', onClick: async () => {
      if (!(await confirmBox('Delete this stage?', `“${m0.label}” is removed from the timeline.`, 'Delete', true))) return false;
      await save(list.filter((x) => x.id !== m0.id)); toast('Stage deleted');
    } }] : []), { label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
      const label = m.querySelector('#mL').value.trim();
      if (!label) throw new Error('Name the stage.');
      const row = { id: m1.id, label, after: m.querySelector('#mA').value, date: m.querySelector('#mD').value || null, done: m.querySelector('#mOk').checked };
      await save(m0 ? list.map((x) => (x.id === m0.id ? row : x)) : [...list, row]); toast('Stage saved');
    } }],
  });
}

/** The timeline: standard steps with the RCIC's own stages after the step each follows. Clickable for staff who can edit. */
export function stepperHtml(c, edit, { add = true } = {}) {
  const end = ENDS.includes(c.status) ? c.status : 'approved';
  const steps = [...FLOW, end], at = steps.indexOf(c.status);
  const ms = (Array.isArray(c.milestones) ? c.milestones : []).slice().sort((a, b) => String(a.date || '9').localeCompare(String(b.date || '9')));
  const items = [];
  steps.forEach((s, i) => {
    const cls = i < at ? 'done' : i === at ? 'cur' : '';
    const when = s === 'open' ? c.opened_on : s === 'submitted' ? c.submitted_on : i === 4 ? c.decision_on : null;
    items.push(`<div class="st ${cls}${edit ? ' st-click' : ''}" ${edit ? `data-st="${i === 4 ? 'end' : s}" title="Move the case to this stage"` : ''}><i>${i < at ? '✓' : i + 1}</i><span>${esc(LABEL[s])}${when ? `<small>${esc(fmtDate(when))}</small>` : i === at && i < 4 ? '<small>Current stage</small>' : ''}</span></div>`);
    ms.filter((m) => m.after === s).forEach((m) => items.push(`<div class="st st-own ${m.done ? 'done' : ''}${edit ? ' st-click' : ''}" ${edit ? `data-ms="${esc(m.id)}" title="Change or delete this stage"` : ''}><i>${m.done ? '✓' : '•'}</i><span>${esc(m.label)}${m.date ? `<small>${esc(m.date)}</small>` : ''}</span></div>`));
  });
  return `<style>.st-click{cursor:pointer}.st-click:hover span{text-decoration:underline}.stepper .st-own i{width:22px;height:22px;margin-top:4px;font-size:11px;border-style:dashed}
    .stepper .st-own span{font-style:italic}.stepper .st span small{display:block;font-style:normal;color:var(--muted);font-size:11px}</style>
    <div class="stepper">${items.join('')}</div>
    ${edit && add ? '<div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn btn-sm btn-ghost" id="addStage">+ Add your own stage</button></div>' : ''}`;
}

export function wireStepper(root, c) {
  root.querySelectorAll('[data-st]').forEach((b) => (b.onclick = () => setStage(c, b.dataset.st)));
  root.querySelectorAll('[data-ms]').forEach((b) => (b.onclick = () => editMilestone(c, (c.milestones || []).find((m) => m.id === b.dataset.ms))));
  root.querySelector('#addStage')?.addEventListener('click', () => editMilestone(c));
}
