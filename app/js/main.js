// App bootstrap: session → profile & permissions → shell → hash router.
import { db, state, can, canDraftAgreements, isStaff, esc, icon, avatarHtml, fmtDate, ROLE_LABEL, loadStaff, fail, toast } from './core.js';
import { showLogin, showSetPassword, showLinkError, showMfaChallenge, showMfaSetup } from './auth.js';
import { loadFlags, matchFlags, REASON_LABEL } from './flags.js';
performance.setResourceTimingBufferSize?.(2000);
try { if (localStorage.getItem('gi_theme') === 'dark') document.documentElement.dataset.theme = 'dark'; } catch { /* storage off */ }
window.addEventListener('toggle-theme', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  if (dark) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
  try { localStorage.setItem('gi_theme', dark ? 'dark' : 'light'); } catch { /* storage off */ }
}); // keep the list of loaded scripts for healStaleModules

const NAV = [
  { group: 'Overview' },
  { path: '/', label: 'Command centre', icon: 'home', show: () => isStaff() },
  { path: '/overview', label: 'Practice overview', icon: 'bars', show: () => isStaff() },
  { path: '/today', label: 'Today', icon: 'sun', show: () => isStaff() && !isMarketingOnly() },
  { path: '/board', label: 'Case Board', icon: 'layers', show: () => can('crm.view') },
  { path: '/health', label: 'Practice Health', icon: 'bars', show: () => can('crm.view') || can('finance.view') },
  { path: '/guide', label: 'How it works', icon: 'book', show: () => isStaff() },
  { path: '/updates', label: 'System updates', icon: 'sparkle', show: () => isStaff() },
  { path: '/assistant', label: 'AI Assistant', icon: 'sparkle', show: () => isStaff() },
  { path: '/agent', label: 'AI Agent', icon: 'sparkle', show: () => state.profile?.role === 'owner', count: 'agent_waiting', red: true },
  { path: '/intake', label: 'AI Intake', icon: 'upload', show: () => state.profile?.role === 'owner' },
  { path: '/email', label: 'Email', icon: 'mail', show: () => isStaff() },
  { path: '/calendar', label: 'Calendar', icon: 'calendar', show: () => isStaff() },
  { path: '/web-bookings', label: 'Online Bookings', icon: 'calendar', show: () => can('finance.view') || can('crm.view') },
  { path: '/chat', label: 'Team Chat', icon: 'chat', show: () => isStaff(), count: 'chat_unread' },
  { path: '/teams', label: 'Microsoft Teams', icon: 'users', show: () => isStaff() },
  { path: '/worktime', label: 'Work Time', icon: 'clock', show: () => isStaff() },
  { path: '/goals', label: 'Goals & KPIs', icon: 'award', show: () => isStaff(), count: 'goal_comments', red: true },
  { path: '/pd', label: 'My Development', icon: 'trend', show: () => isStaff() },
  { path: '/meetings', label: 'Meetings', icon: 'users', show: () => isStaff(), count: 'meetings_new', red: true },
  { path: '/my-documents', label: 'My Documents', icon: 'folder', show: () => isStaff(), count: 'docs_to_sign', red: true },
  { path: '/shared-files', label: 'Shared Files', icon: 'folder', show: () => isStaff() },
  { path: '/my-invoices', label: 'My Invoices', icon: 'dollar', show: () => isStaff() && !!state.isContractor },
  { group: 'IRCC' },
  { path: '/ircc', label: 'IRCC Portal', icon: 'globe', show: () => can('crm.view') },
  { path: '/forms', label: 'IRCC Forms', icon: 'note', show: () => isStaff() },
  { path: '/programs', label: 'Program Library', icon: 'route', show: () => can('checklists.work') || can('cases.approve') || can('crm.view') },
  { path: '/deadlines', label: 'Deadlines', icon: 'clock', show: () => can('crm.view'), count: 'deadlines_due', red: true },
  { path: '/ircc-mail', label: 'IRCC Emails', icon: 'mail', show: () => can('crm.view'), count: 'ircc_mail', red: true },
  { group: 'CRM' },
  { path: '/contacts', label: 'Contacts', icon: 'users', show: () => can('crm.view') },
  { path: '/companies', label: 'Companies', icon: 'briefcase', show: () => can('crm.view') },
  { path: '/deals', label: 'Deals', icon: 'trend', show: () => can('crm.view') },
  { path: '/pipeline', label: 'Lead Pipeline', icon: 'kanban', show: () => can('crm.view') },
  { path: '/activities', label: 'Activities', icon: 'phone', show: () => can('crm.view') },
  { path: '/calls', label: 'Call Log', icon: 'phone', show: () => can('crm.view') },
  { path: '/flags', label: 'Flagged', icon: 'alert', show: () => can('crm.view') },
  { path: '/cases', label: 'Cases', icon: 'file', show: () => can('crm.view') },
  { path: '/letters', label: 'Submission Letters', icon: 'note', show: () => can('letters.view') },
  { path: '/documents', label: 'Documents', icon: 'folder', show: () => can('documents.view') },
  { path: '/checklists', label: 'Checklists', icon: 'checksq', show: () => can('checklists.work') || can('cases.approve') || can('crm.view'), count: 'my_checklists' },
  { path: '/portal', label: 'Client Portal', icon: 'shield', show: () => can('crm.view'), count: 'portal_unread', red: true },
  { path: '/assessments', label: 'Assessments', icon: 'clipboard', show: () => can('intake.view'), count: 'new_assessments' },
  { path: '/pathways', label: 'Pathway Assessments', icon: 'route', show: () => can('pathway.view') },
  { path: '/tasks', label: 'Tasks', icon: 'checksq', show: () => isStaff(), count: 'tasks_overdue', red: true },
  { path: '/crm-reports', label: 'CRM Reports', icon: 'trend', show: () => can('crm.view') },
  { path: '/weekly', label: 'Weekly Report', icon: 'calendar', show: () => can('crm.view') },
  { group: 'Accounting' },
  { path: '/accounting', label: 'Overview', icon: 'dollar', show: () => can('finance.view') },
  { path: '/invoices', label: 'Sales & Invoices', icon: 'file', show: () => can('finance.view') },
  { path: '/client-receipts', label: 'Client Receipts', icon: 'dollar', show: () => can('finance.view'), count: 'receipts_pending', red: true },
  { path: '/expenses', label: 'Expenses & Bills', icon: 'briefcase', show: () => can('finance.view') },
  { path: '/receipts', label: 'Expense Receipts', icon: 'camera', show: () => can('finance.view') },
  { path: '/banking', label: 'Banking', icon: 'home', show: () => can('finance.view') },
  { path: '/billing', label: 'Work to Bill', icon: 'wallet', show: () => can('billing.prepare') || can('finance.manage'), count: 'bill_work', red: true },
  { path: '/trust', label: 'Trust (Client Funds)', icon: 'lock', show: () => can('finance.view') },
  { path: '/reports', label: 'Reports', icon: 'trend', show: () => can('finance.view') },
  { path: '/coa', label: 'Chart of Accounts', icon: 'note', show: () => can('finance.view') },
  { path: '/journal', label: 'Journal', icon: 'history', show: () => can('finance.view') },
  { path: '/items', label: 'Products & Services', icon: 'clipboard', show: () => isStaff() },
  { path: '/payroll', label: 'Payroll', icon: 'coins', show: () => can('staff.manage') || can('finance.manage') },
  { path: '/contractor-invoices', label: 'Contractor Invoices', icon: 'file', show: () => can('staff.manage') || can('finance.manage'), count: 'ci_new', red: true },
  { group: 'Business' },
  { path: '/newsletter', label: 'Newsletter', icon: 'mail', show: () => can('newsletter.view') },
  { path: '/agreements', label: 'Agreements', icon: 'file', show: () => canDraftAgreements() || can('crm.view'), count: 'agr_review' },
  { path: '/esign', label: 'Graceful Sign', icon: 'pen', show: () => can('esign.view') || can('esign.send') },
  { path: '/marketing', label: 'Marketing', icon: 'video', show: () => can('marketing.view') },
  { path: '/marketing-files', label: 'Marketing Files', icon: 'folder', show: () => can('marketing.view') },
  { path: '/scripts', label: 'Video Scripts', icon: 'pen', show: () => can('marketing.view') || can('marketing.approve'), count: 'script_comments', red: true },
  { group: 'Resources' },
  { path: '/resources', label: 'Legal & Research', icon: 'book', show: () => isStaff() },
  { path: '/file-prep', label: 'File Prep (Upload Limits)', icon: 'layers', show: () => isStaff() },
  { group: 'Administration' },
  { path: '/team', label: 'Team & Access', icon: 'shield', show: () => can('staff.manage') },
  { path: '/staff-agreements', label: 'Staff Agreements', icon: 'file', show: () => can('staff.manage') },
  { path: '/settings', label: 'Business Settings', icon: 'settings', show: () => can('settings.manage') },
  { path: '/compliance', label: 'Compliance & CPD', icon: 'award', show: () => isStaff() },
  { path: '/business-files', label: 'Business Files', icon: 'folder', show: () => can('settings.manage'), count: 'bizdocs_due', red: true },
  { path: '/audit', label: 'Audit Log', icon: 'history', show: () => can('audit.view') },
  { path: '/activity-log', label: 'Staff Activity', icon: 'pulse', show: () => can('staff.manage') },
];

// One line under each page title (house style), by menu path.
const SUBTITLE = {
  '/': 'Your practice at a glance: what needs you, money and cases.', '/overview': 'Clients, cases, money and team in one view.',
  '/today': 'Everything that needs you today, most urgent first.', '/board': 'Every active case by stage. Drag a card to move it.',
  '/health': 'How the practice is doing, with the numbers behind it.', '/guide': 'How each part of the Practice Hub works.',
  '/updates': 'What is new in the Practice Hub.', '/assistant': 'Ask questions and draft work with AI.', '/intake': 'Turn documents into a client file with AI.', '/teams': 'Your own Microsoft Teams chats: read and reply here.', '/agent': 'Your AI agent proposes; you approve each action, with its reasons and evidence.',
  '/email': 'Your mailboxes, conversations and sent mail.', '/calendar': 'Appointments, consultations and deadlines.',
  '/web-bookings': 'Manage consultations, appointments and client bookings.', '/chat': 'Talk with your team.', '/worktime': 'Hours worked and time sheets.',
  '/goals': 'Targets, results and progress for the team.', '/pd': 'Your learning, courses and CPD hours.', '/meetings': 'Team meetings, agendas and minutes.',
  '/my-documents': 'Documents shared with you and waiting for your signature.', '/my-invoices': 'Your invoices to the practice.',
  '/ircc': 'Client IRCC accounts and application tracking.', '/forms': 'Fill IRCC forms from the client file.', '/deadlines': 'IRCC letters, medicals, biometrics and other due dates.',
  '/contacts': 'Manage clients, track immigration cases, documents and deadlines.', '/companies': 'Employers and organisations you work with.',
  '/deals': 'Opportunities and expected fees.', '/pipeline': 'Leads by stage, from first contact to retained.', '/activities': 'Calls, meetings and notes across all clients.',
  '/calls': 'Every call in and out, with follow-ups.', '/flags': 'Clients and cases flagged for attention.', '/cases': 'Every immigration case, its stage and next step.',
  '/letters': 'Submission and cover letters.', '/documents': 'Client documents, organised by file.', '/checklists': 'Document checklists for each case.', '/programs': 'Eligibility, documents and fees for each IRCC program, checked against IRCC’s pages every night.',
  '/portal': 'Messages and uploads from the client portal.', '/assessments': 'Eligibility assessments from the website.', '/pathways': 'Pathway assessments and recommendations.',
  '/tasks': 'Tasks and reminders for you and the team.', '/crm-reports': 'Leads, clients and cases in numbers.', '/weekly': 'The week in review.',
  '/accounting': 'Money in, money out and what is owed.', '/invoices': 'Invoices, quotes and payments from clients.', '/client-receipts': 'Payments to confirm and receipts to send.',
  '/expenses': 'Business expenses and bills to pay.', '/receipts': 'Expense receipts to file.', '/banking': 'Bank accounts, statements and matching.',
  '/billing': 'Completed work that is ready to invoice.', '/trust': 'Client funds held in trust.', '/reports': 'Profit and loss, balance sheet and tax reports.',
  '/coa': 'The accounts used in your books.', '/journal': 'Every entry in your books.', '/items': 'Services and fees you offer.', '/payroll': 'Pay runs, pay stubs and remittances.',
  '/contractor-invoices': 'Invoices from contractors to review and pay.', '/newsletter': 'Newsletters to clients and subscribers.', '/agreements': 'Retainer and service agreements.',
  '/esign': 'Send documents for signature and track them.', '/marketing': 'Videos, posts and campaigns.', '/marketing-files': 'Logos, images and videos for marketing.',
  '/scripts': 'Video scripts for review and approval.', '/resources': 'Laws, regulations and research links.', '/file-prep': 'Prepare files to fit IRCC upload limits.',
  '/team': 'Staff, roles and what each person can see.', '/staff-agreements': 'Agreements with staff and contractors.', '/settings': 'Business details, pricing and preferences.',
  '/ircc-mail': 'Emails from IRCC, filed in each client’s folder by their numbers.', '/compliance': 'CPD hours and the yearly compliance pack for the College.', '/business-files': 'Licences, insurance and other business records.', '/audit': 'Who changed what, and when.', '/activity-log': 'What the team has been working on.',
  '/shared-files': 'The team’s shared documents, kept in SharePoint.',
  '/account': 'Your profile, photo and sign-in.',
};

// Pages the marketing role sees (everything else is hidden and redirected to Marketing).
const MARKETING_PAGES = new Set(['/marketing', '/marketing-files', '/assistant', '/updates', '/guide', '/chat', '/teams', '/worktime', '/tasks', '/email', '/calendar', '/goals', '/meetings', '/activity-log', '/my-documents', '/shared-files', '/scripts', '/pd', '/my-invoices']);
const marketingAllowed = (p) => MARKETING_PAGES.has(p) || [...MARKETING_PAGES].some((x) => p.startsWith(x + '/'));
const isMarketingOnly = () => state.profile?.role === 'marketing';

const ROUTES = [
  [/^\/$/, 'command', 'Command centre'],
  [/^\/overview$/, 'dashboard', 'Practice overview'],
  [/^\/resources$/, 'resources', 'Legal & Research Resources'],
  [/^\/assistant$/, 'assistant', 'AI Assistant'],
  [/^\/intake$/, 'intake', 'AI Intake'],
  [/^\/agent$/, 'agent', 'AI Agent'],
  [/^\/teams$/, 'teams', 'Microsoft Teams'],
  [/^\/updates$/, 'updates', 'System updates'],
  [/^\/updates\/([\w-]+)$/, 'updates', 'System update'],
  [/^\/chat$/, 'chat', 'Team Chat'],
  [/^\/worktime$/, 'worktime', 'Work Time'],
  [/^\/goals$/, 'goals', 'Goals & KPIs'],
  [/^\/meetings$/, 'meetings', 'Meetings'],
  [/^\/meetings\/([\w-]+)$/, 'meetings', 'Meeting'],
  [/^\/activity-log$/, 'activity-log', 'Staff Activity'],
  [/^\/today$/, 'today', 'Today'],
  [/^\/health$/, 'health', 'Practice Health'],
  [/^\/board$/, 'board', 'Case Board'],
  [/^\/marketing-files$/, 'marketing-files', 'Marketing Files'],
  [/^\/shared-files$/, 'shared-files', 'Shared Files'],
  [/^\/my-documents$/, 'my-documents', 'My Documents'],
  [/^\/pd$/, 'pd', 'My Development'],
  [/^\/my-invoices$/, 'my-invoices', 'My Invoices'],
  [/^\/contractor-invoices$/, 'contractor-invoices', 'Contractor Invoices'],
  [/^\/payroll$/, 'payroll', 'Payroll'],
  [/^\/payroll\/([\w-]+)$/, 'payroll', 'Pay run'],
  [/^\/email$/, 'email', 'Email'],
  [/^\/calendar$/, 'calendar', 'Calendar'],
  [/^\/web-bookings$/, 'web-bookings', 'Online Bookings'],
  [/^\/receipts$/, 'receipts', 'Expense Receipts'],
  [/^\/client-receipts$/, 'client-receipts', 'Client Receipts'],
  [/^\/client-receipts\/(payment|trust)\/([\w-]+)$/, 'client-receipts', 'Receipt'],
  [/^\/client-receipts\/(combined)\/((?:payment|trust):[\w,-]+)$/, 'client-receipts', 'Combined receipt'],
  [/^\/ircc$/, 'ircc', 'IRCC Portal'],
  [/^\/assessments$/, 'assessments', 'Assessments'],
  [/^\/assessments\/new$/, 'assessment-new', 'New assessment'],
  [/^\/assessments\/([\w-]+)$/, 'assessment', 'Assessment'],
  [/^\/portal$/, 'portal-inbox', 'Client Portal'],
  [/^\/pathways$/, 'pathways', 'Pathway Assessments'],
  [/^\/staff-agreements$/, 'staff-agreements', 'Staff Agreements'],
  [/^\/staff-agreements\/([\w-]+)$/, 'staff-agreements', 'Staff agreement'],
  [/^\/pathways\/([\w-]+)$/, 'pathway', 'Pathway assessment'],
  [/^\/pipeline$/, 'pipeline', 'Lead Pipeline'],
  [/^\/contacts$/, 'contacts', 'Contacts'],
  [/^\/contacts\/([\w-]+)$/, 'contact', 'Contact'],
  [/^\/companies$/, 'companies', 'Companies'],
  [/^\/companies\/([\w-]+)$/, 'company', 'Company'],
  [/^\/deals$/, 'deals', 'Deals'],
  [/^\/activities$/, 'activities', 'Activities'],
  [/^\/calls$/, 'calls', 'Call Log'],
  [/^\/flags$/, 'flags', 'Flagged'],
  [/^\/marketing$/, 'marketing', 'Marketing'],
  [/^\/scripts$/, 'scripts', 'Video Scripts'],
  [/^\/scripts\/([\w-]+)$/, 'scripts', 'Video script'],
  [/^\/cases$/, 'cases', 'Cases'],
  [/^\/cases\/([\w-]+)$/, 'case', 'Case'],
  [/^\/ircc-fill\/([\w-]+)$/, 'ircc-fill', 'IRCC form review'],
  [/^\/letters$/, 'letters', 'Submission Letters'],
  [/^\/letters\/([\w-]+)$/, 'letter', 'Submission letter'],
  [/^\/documents$/, 'documents', 'Client documents'],
  [/^\/programs$/, 'programs', 'Program Library'],
  [/^\/programs\/([\w-]+)$/, 'programs', 'Program'],
  [/^\/checklists$/, 'checklists', 'Checklists'],
  [/^\/checklists\/([\w-]+)$/, 'checklist', 'Checklist'],
  [/^\/guide$/, 'guide', 'How the dashboard works'],
  [/^\/crm-reports$/, 'crm-reports', 'CRM Reports'],
  [/^\/tasks$/, 'tasks', 'Tasks'],
  [/^\/deadlines$/, 'deadlines', 'Deadlines'],
  [/^\/forms$/, 'forms', 'IRCC Forms'],
  [/^\/weekly$/, 'weekly', 'Weekly Report'],
  [/^\/file-prep$/, 'file-prep', 'File Prep for Portal Upload Limits'],
  [/^\/compliance$/, 'compliance', 'Compliance & CPD'],
  [/^\/ircc-mail$/, 'ircc-mail', 'IRCC Emails'],
  [/^\/business-files$/, 'business-files', 'Business Files'],
  [/^\/accounting$/, 'accounting', 'Accounting'],
  [/^\/invoices$/, 'invoices', 'Sales & Invoices'],
  [/^\/invoices\/([\w-]+)$/, 'invoice', 'Invoice'],
  [/^\/expenses$/, 'expenses', 'Expenses & Bills'],
  [/^\/banking$/, 'banking', 'Banking'],
  [/^\/trust$/, 'trust', 'Trust (Client Funds)'],
  [/^\/reports$/, 'reports', 'Reports'],
  [/^\/coa$/, 'coa', 'Chart of Accounts'],
  [/^\/journal$/, 'journal', 'Journal'],
  [/^\/items$/, 'items', 'Products & Services'],
  [/^\/newsletter$/, 'newsletter', 'Newsletter'],
  [/^\/team$/, 'team', 'Team & Access'],
  [/^\/settings$/, 'settings', 'Business Settings'],
  [/^\/audit$/, 'audit', 'Audit Log'],
  [/^\/account$/, 'account', 'My Account'],
  [/^\/agreements$/, 'agreements', 'Agreements'],
  [/^\/esign$/, 'esign', 'Graceful Sign'],
  [/^\/billing$/, 'credit', 'Work to bill'],
  [/^\/esign\/([\w-]+)$/, 'esign', 'Graceful Sign'],
  [/^\/agreements\/([\w-]+)$/, 'agreement', 'Agreement'],
];

let shellBuilt = false;
let counts = {};
let unreadComments = [];
let myNotes = [];

async function boot() {
  const app = document.getElementById('app');
  // Links from invite / reset emails arrive with tokens or errors in the URL fragment
  // Read the link fragment once; later re-boots (after saving a password or signing in) must not see it again
  const authHash = window.__authHash || '';
  window.__authHash = '';
  if (/error_description=/.test(authHash)) {
    const desc = decodeURIComponent((authHash.match(/error_description=([^&]+)/) || [])[1] || '').replace(/\+/g, ' ');
    history.replaceState(null, '', location.pathname);
    return showLinkError(desc);
  }
  const kindMatch = authHash.match(/type=(invite|recovery|signup|magiclink)/);
  if (kindMatch) sessionStorage.setItem('gi_auth_kind', kindMatch[1]);

  const { data: { session } } = await db.auth.getSession();
  if (!session) { shellBuilt = false; return showLogin(); }
  if (/access_token=/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/');

  const kind = sessionStorage.getItem('gi_auth_kind');
  if (kind === 'invite' || kind === 'recovery') return showSetPassword(kind);

  // Two-step verification: the code step whenever a method is set up (authenticator app or text message).
  const { data: aal } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  const verified = aal?.currentLevel === 'aal2';
  if (!verified) {
    const { data: f } = await db.auth.mfa.listFactors();
    const ready = (f?.all || []).filter((x) => x.status === 'verified');
    if (ready.length) return showMfaChallenge(ready);
  }

  state.user = session.user;
  const { data: profile, error } = await db.from('profiles').select('*').eq('id', session.user.id).single();
  if (error || !profile) { app.innerHTML = '<div class="loading">Your account is not set up yet. Contact the administrator.</div>'; return; }
  if (!profile.active) { await db.auth.signOut(); return showLogin('This account has been deactivated.'); }
  if (profile.role !== 'client' && !/@gracefulimmigration\.ca$/i.test(session.user.email || '')) {
    await db.auth.signOut();
    return showLogin('Staff access requires a company email address (@gracefulimmigration.ca). Ask the administrator to invite you with your company email.');
  }
  // Staff must set up two-step verification before anything opens (the database also refuses data without it).
  if (profile.role !== 'client' && !verified) return showMfaSetup();
  state.profile = profile;
  const { data: perms } = await db.rpc('my_permissions');
  state.perms = new Set(perms || []);
  if (isStaff()) await loadStaff();

  if (!isStaff()) {
    // Clients get the client portal (their own file only)
    document.title = 'Client portal · Graceful Immigration';
    return (await import('./portal.js')).renderPortal(app);
  }
  buildShell();
  route();
  import('./worktime.js').then((m) => m.startWorkTimer()).catch(() => {});
}

// Colour themes of the new look: key, name, sidebar colour, accent colour
const PALETTES = [['', 'Sapphire & sand', '#1F3D6B', '#3D68C4'], ['ocean', 'Ocean', '#12445A', '#1B7FA3'], ['emerald', 'Emerald', '#17453F', '#1E8A70'], ['plum', 'Plum', '#3D2F66', '#6E56CF'], ['graphite', 'Graphite & gold', '#2C323B', '#B9822A']];

function buildShell() {
  const app = document.getElementById('app');
  const p = state.profile;
  // Pro look by default; the classic navy & gold look can be chosen in the profile menu.
  const classic = localStorage.getItem('gi-look') === 'classic';
  const pal = (localStorage.getItem('gi-pal') || '').replace(/[^a-z]/g, '');
  // The menu can be dragged wider or narrower (saved on this computer); double-click the edge to reset.
  queueMicrotask(() => {
    const h = document.getElementById('sbResize'), lay = document.querySelector('.layout');
    if (!h || !lay) return;
    h.onpointerdown = (e) => {
      e.preventDefault(); h.setPointerCapture(e.pointerId); document.body.classList.add('sb-dragging');
      const move = (ev) => { const w = Math.min(420, Math.max(200, Math.round(ev.clientX))); lay.style.setProperty('--sbw', `${w}px`); };
      const up = () => { h.removeEventListener('pointermove', move); document.body.classList.remove('sb-dragging');
        const w = parseInt(lay.style.getPropertyValue('--sbw'), 10); if (w) localStorage.setItem('gi-sbw', w); };
      h.addEventListener('pointermove', move); h.addEventListener('pointerup', up, { once: true }); h.addEventListener('pointercancel', up, { once: true });
    };
    h.ondblclick = () => { lay.style.removeProperty('--sbw'); localStorage.removeItem('gi-sbw'); };
  });
  const saved = Number(localStorage.getItem('gi-sbw')), sbw = saved ? Math.min(420, Math.max(200, saved)) : null;
  app.innerHTML = `<div class="layout${classic ? '' : ' pro'}"${pal ? ` data-pal="${pal}"` : ''}${sbw ? ` style="--sbw:${sbw}px"` : ''}>
    <aside class="sidebar" id="sidebar"><div class="sb-resize" id="sbResize" role="separator" aria-orientation="vertical" aria-label="Drag to resize the menu" title="Drag to make the menu wider or narrower · double-click to reset"></div>
      <a class="sb-brand" href="#/"><img src="../public/img/logo-emblem.png" alt=""><b>GRACEFUL</b><span>Immigration Consultant Inc.</span><em class="sb-lic" title="Regulated Canadian Immigration Consultant, licensed to appear before the Immigration and Refugee Board">RCIC-IRB</em></a>
      <nav class="sb-nav" id="sbNav"></nav>
      <div class="sb-foot"><a class="sb-help" href="#/guide">${icon('book')}<span><b>Need help?</b><small>How the dashboard works</small></span>${icon('arrowr')}</a>
        <a class="sb-site" href="../public/index.html" target="_blank" rel="noopener">View website ↗</a></div>
    </aside>
    <div class="main${classic ? ' themed' : ''}">
      <nav class="toptabs" id="topTabs" aria-label="Menu sections"></nav>
      <header class="topbar">
        <button class="menu-btn btn btn-ghost btn-sm" id="menuBtn" aria-label="Menu">${icon('menu')}</button>
        <button type="button" class="tb-back" id="backBtn" hidden title="Back to the previous page (Alt+←)">${icon('arrowL')}<span>Back</span></button>
        <h1 id="pageTitle">Dashboard</h1>
        <div class="search">${icon('search')}<input id="gSearch" placeholder="Search…  (Ctrl+K for commands)" autocomplete="off"><div class="search-results" id="gResults" hidden></div></div>
        <div style="position:relative"><button class="btn btn-gold" id="plusNew">${icon('plus')} New</button></div>
        <div style="position:relative"><button class="bell" id="bell" aria-label="Notifications">${icon('bell')}<span class="bell-n" id="bellN" hidden></span></button></div>
        <button class="user-chip" id="userChip">
          <span id="chipAv">${avatarHtml(p)}</span>
          <span class="meta"><b>${esc(p.full_name || p.email)}</b><span>${esc(p.job_title || ROLE_LABEL[p.role])}</span></span>
          ${icon('down')}
        </button>
      </header>
      <main class="content" id="view"></main>
    </div>
  </div>`;
  shellBuilt = true;
  renderNav();
  document.getElementById('menuBtn').onclick = () => document.getElementById('sidebar').classList.toggle('open');
  // Phones: with the menu open, a tap on the page closes it
  document.querySelector('.main').addEventListener('click', (e) => { const sb = document.getElementById('sidebar');
    if (sb.classList.contains('open') && !e.target.closest('#menuBtn, #topTabs')) { e.preventDefault(); e.stopPropagation(); sb.classList.remove('open'); } }, true);
  document.getElementById('userChip').onclick = (e) => {
    e.stopPropagation();
    const old = document.querySelector('.dropdown'); if (old) return old.remove();
    const d = document.createElement('div'); d.className = 'dropdown';
    d.innerHTML = `<a href="#/account">${icon('user')} My profile &amp; photo</a><a href="#/guide">${icon('book')} How it works</a><a href="#/resources">${icon('book')} Resources</a>
      <button id="thm">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')} ${document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
      ${localStorage.getItem('gi-look') === 'classic' ? '' : `<div style="padding:8px 10px 0;font-size:11.5px;font-weight:700;color:#667085;text-transform:uppercase;letter-spacing:.06em">Colour theme</div><div class="pal-pick">${PALETTES.map(([k, l, a, b]) => `<button data-pal="${k}" title="${l}" class="${(localStorage.getItem('gi-pal') || '') === k ? 'on' : ''}" style="background:linear-gradient(135deg,${a} 50%,${b} 50%)"></button>`).join('')}</div>`}
      <button id="look">${icon('layers')} ${localStorage.getItem('gi-look') === 'classic' ? 'New look' : 'Classic look (navy & gold)'}</button>
      <button id="inst">${icon('monitor')} Install the app</button><button id="psh">${icon('bell')} Phone notifications…</button><button id="lo">${icon('logout')} Sign out</button>`;
    e.currentTarget.appendChild(d);
    d.querySelector('#thm').onclick = () => window.dispatchEvent(new Event('toggle-theme'));
    d.querySelectorAll('[data-pal]').forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); const k = b.dataset.pal; if (k) localStorage.setItem('gi-pal', k); else localStorage.removeItem('gi-pal');
      const lay = document.querySelector('.layout'); if (k) lay.dataset.pal = k; else delete lay.dataset.pal; d.querySelectorAll('[data-pal]').forEach((x) => x.classList.toggle('on', x === b)); }));
    d.querySelector('#look').onclick = () => { if (localStorage.getItem('gi-look') === 'classic') localStorage.removeItem('gi-look'); else localStorage.setItem('gi-look', 'classic'); location.reload(); };
    import('./pwa.js').then(async (w) => {
      if (w.installed()) d.querySelector('#inst').remove(); else d.querySelector('#inst').onclick = () => w.install();
      const on = await w.pushOn(); const b = d.querySelector('#psh'); if (b) { b.innerHTML = `${icon('bell')} ${on ? 'Turn off notifications here' : 'Turn on phone notifications'}`; b.onclick = () => w.togglePush(); }
    }).catch(() => {});
    d.querySelector('#lo').onclick = async () => { try { const w = await import('./worktime.js'); w.track('signout', 'Signed out'); await w.flushActivity(); } catch { /* sign out anyway */ } await db.auth.signOut(); location.hash = ''; location.reload(); };
    setTimeout(() => document.addEventListener('click', () => d.remove(), { once: true }));
  };
  setupSearch();
  import('./cmdk.js').then((m) => m.initCmdk(NAV.filter((n) => n.path && n.show() && !(isMarketingOnly() && !MARKETING_PAGES.has(n.path))))).catch(() => {});
  import('./pwa.js').then((m) => m.initPwa()).catch(() => {});
  // Load the most-used pages in the background once the dashboard is idle, so opening them is instant
  (window.requestIdleCallback || ((f) => setTimeout(f, 2500)))(() => ['today', 'contact', 'contacts', 'tasks', 'invoices', 'trust'].forEach((v, i) => setTimeout(() => import(`./views/${v}.js`).catch(() => {}), i * 400)));
  // Every form: country lists, phone country codes and address search (found by the box's label)
  import('./smart-fields.js').then((m) => m.initSmartFields()).catch(() => {});
  // Owner: a "Fill with AI" button on every form window (documents and text → the form's fields)
  if (state.profile?.role === 'owner' && !window.__giAiFill) {
    window.__giAiFill = true;
    new MutationObserver((recs) => recs.forEach((r) => r.addedNodes.forEach((n) => {
      if (n.nodeType === 1 && n.classList.contains('overlay')) setTimeout(() => import('./ai-fill.js').then((m) => m.offerAiFill(n)).catch(() => {}), 350);
    }))).observe(document.body, { childList: true });
  }
  // A new device or browser for this account → the person gets a "new sign-in" alert (on every other device too)
  try {
    let dev = localStorage.getItem('gi_device'); if (!dev) { dev = crypto.randomUUID(); localStorage.setItem('gi_device', dev); }
    const ua = navigator.userAgent, label = `${/iphone|ipad/i.test(ua) ? 'iPhone/iPad' : /android/i.test(ua) ? 'Android phone' : /mac/i.test(ua) ? 'Mac' : /windows/i.test(ua) ? 'Windows computer' : 'a device'} · ${ua.match(/(Edg|Chrome|Firefox|Safari)\//)?.[1]?.replace('Edg', 'Edge') || 'browser'}`;
    db.rpc('register_device', { p_device: dev, p_label: label }).then(() => {}, () => {});
  } catch { /* storage off */ }
  setupNewMenu();
  setupBell();
  setupChatAlerts();
  if (isStaff()) import('./deadline-flag.js').then((m) => m.startDeadlineReminder()).catch(() => {});
  if (isStaff()) import('./presence.js').then((p) => p.startPresence()).catch(() => {});
  refreshCounts();
  import('./views/meetings.js').then((m) => setTimeout(m.checkNewAgendas, 1500)).catch(() => {});
  import('./notifications.js').then((m) => { m.listen(); setTimeout(m.welcome, 2600); }).catch(() => {});
  // Catch online card payments (invoices and paid bookings) whose page was closed before they were confirmed.
  if (can('finance.view')) import('./core.js').then((c) => c.callFn('pay', { action: 'sync' })).then((r) => { if (r?.recorded) toast(`${r.recorded} online card payment${r.recorded > 1 ? 's' : ''} recorded`); }).catch(() => {});
}

// New team-chat messages: update the unread count and show a toast when not on the chat page.
let chatAlerts = null;
let dcAlerts = null;
function setupChatAlerts() {
  // Comments & questions on goals and video scripts: pop-up and counts.
  if (dcAlerts) db.removeChannel(dcAlerts);
  dcAlerts = db.channel('discussion-alerts').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'discussion_comments' }, ({ new: c }) => {
    if (c.author_id === state.profile.id) return;
    refreshCounts();
    const here = location.hash.includes(c.entity_id);
    if (!here) toast(`${c.kind === 'question' ? '❓' : '💬'} ${state.staff.find((s) => s.id === c.author_id)?.full_name || 'Team'}: ${c.body.length > 80 ? c.body.slice(0, 80) + '…' : c.body}`);
  }).subscribe();
  if (chatAlerts) db.removeChannel(chatAlerts);
  chatAlerts = db.channel('team-chat-alerts').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, ({ new: m }) => {
    if (m.author_id === state.profile.id) return;
    refreshCounts();
    if (!location.hash.startsWith('#/chat')) {
      const who = state.staff.find((s) => s.id === m.author_id);
      toast(`💬 ${who?.full_name || 'Team'}: ${m.body.length > 70 ? m.body.slice(0, 70) + '…' : m.body}`);
    }
  }).subscribe();
}

// Profile changes (e.g. a new photo) refresh the chip without a reload.
window.addEventListener('profile-changed', () => {
  const p = state.profile, av = document.getElementById('chipAv');
  if (!av) return;
  av.innerHTML = avatarHtml(p);
  const meta = document.querySelector('#userChip .meta');
  meta.innerHTML = `<b>${esc(p.full_name || p.email)}</b><span>${esc(p.job_title || ROLE_LABEL[p.role])}</span>`;
});

function setupBell() {
  const btn = document.getElementById('bell');
  btn.onclick = async (e) => {
    e.stopPropagation();
    const old = document.querySelector('.bellmenu'); if (old) return old.remove();
    const d = document.createElement('div'); d.className = 'dropdown bellmenu';
    d.innerHTML = '<div class="dk-muted" style="padding:10px">Loading…</div>';
    btn.parentElement.appendChild(d);
    setTimeout(() => document.addEventListener('click', (ev) => { if (!d.contains(ev.target)) d.remove(); }, { once: true }));
    const in30 = new Date(Date.now() + 30 * 86400000).toLocaleDateString('en-CA');
    const [a, t, k] = await Promise.all([
      can('intake.view') ? db.from('intake_submissions').select('id, triage_level, created_at, contacts(full_name)').eq('status', 'new').order('created_at', { ascending: false }).limit(5) : { data: [] },
      db.from('tasks').select('id, title, due_date').eq('done', false).eq('assigned_to', state.profile.id).lte('due_date', new Date().toLocaleDateString('en-CA')).order('due_date').limit(5),
      can('crm.view') ? db.from('key_dates').select('id, doc_type, expires_on, contacts(full_name)').lte('expires_on', in30).order('expires_on').limit(5) : { data: [] },
    ]);
    const item = (href, ico, title, sub, cls = '') => `<a href="${href}" class="bm-i ${cls}">${icon(ico)}<span>${title}<small>${sub}</small></span></a>`;
    // Notifications can be cleared; what is under "Still to do" leaves the list when it is done or read.
    let notes = [...myNotes];
    const todo = [
      ...unreadComments.filter((x) => !myNotes.some((n) => (n.link || '').includes(x.entity_id))).slice(0, 6).map((x) => item(x.entity === 'goal' ? `#/goals?u=${x.goal_user}&c=${x.entity_id}` : `#/scripts/${x.entity_id}`, 'chat',
        `${x.kind === 'question' ? '❓ ' : '💬 '}${esc(state.staff.find((s) => s.id === x.author_id)?.full_name || 'Team')} · ${esc(x.title || '')}`, esc(x.body), x.kind === 'question' ? 'red' : '')),
      ...(a.data || []).map((x) => item(`#/assessments/${x.id}`, 'clipboard', `New assessment — ${esc(x.contacts?.full_name || 'Unknown')}`, `${x.triage_level === 'RED' ? 'URGENT · ' : ''}${fmtDate(x.created_at)}`, x.triage_level === 'RED' ? 'red' : '')),
      ...(t.data || []).map((x) => item('#/tasks', 'checksq', esc(x.title), `Due ${fmtDate(x.due_date)}`)),
      ...(k.data || []).map((x) => item('#/', 'file', `${esc(x.doc_type)} expiring — ${esc(x.contacts?.full_name || '')}`, fmtDate(x.expires_on))),
    ];
    const paint = () => {
      const list = notes.slice(0, 8).map((x) => `<div class="bm-r">${item(esc(x.link || '#/'), { goal: 'award', script: 'pen' }[x.kind] || 'bell', `🔔 ${esc(x.title)}`, esc(x.body || '')).replace('<a ', `<a data-note="${x.id}" `)}<button type="button" class="bm-x" data-clear="${x.id}" title="Clear" aria-label="Clear: ${esc(x.title)}">×</button></div>`).join('');
      d.innerHTML = `<div class="bm-h bm-top"><span>Notifications</span>${notes.length ? '<button type="button" class="bm-clear" data-clear="all">Clear all</button>' : ''}</div>`
        + (list || `<div class="dk-muted" style="padding:12px">${todo.length ? 'No new notifications.' : 'Nothing needs your attention right now.'}</div>`)
        + (todo.length ? `<div class="bm-h">Still to do</div>${todo.join('')}` : '');
    };
    paint();
    d.onclick = async (ev) => {
      const c = ev.target.closest('[data-clear]');
      if (c) {
        ev.stopPropagation();   // keep the list open
        const before = notes, all = c.dataset.clear === 'all';
        notes = all ? [] : notes.filter((x) => String(x.id) !== c.dataset.clear); paint();
        try { const m = await import('./notifications.js'); await (all ? m.clearAll(before[0].created_at) : m.clearOne(c.dataset.clear)); }
        catch { notes = before; paint(); toast('Could not clear. Check your connection and try again.'); }
        return;
      }
      const a = ev.target.closest('a'); if (!a) return;
      if (a.dataset.note) import('./notifications.js').then((m) => m.markRead([a.dataset.note]));
      d.remove();
    };
  };
}

async function setupNewMenu() {
  const btn = document.getElementById('plusNew');
  const fin = await import('./fin.js'), crm = await import('./crm.js');
  const owner = state.profile?.role === 'owner', fm = can('finance.manage'), ce = can('crm.edit');
  // section: [title, icon, tone, [[allowed, label, line, icon, action]]]
  const sections = [
    ['Clients & cases', 'users', 'blue', [[ce, 'New client', 'Add a new client to your CRM', 'user', () => (location.hash = '#/contacts?new=1')],
      [ce, 'New case', 'Open a new immigration case', 'folder', () => crm.editCase()], [ce, 'New deal', 'Track a new opportunity', 'handshake', () => crm.editDeal()]]],
    ['Appointments & communications', 'calendar', 'blue', [[ce, 'New appointment', 'Book a consultation or meeting', 'calendar', () => crm.editAppointment()],
      [isStaff(), 'Send email', 'Compose and send an email', 'mail', () => (location.hash = '#/email')], [ce, 'Log activity', 'Record a call, meeting or client update', 'pulse', () => crm.logActivity()]]],
    ['Documents & other', 'folder', 'purple', [[can('documents.view'), 'Upload document', 'Add files to a client or case', 'upload', () => (location.hash = '#/documents')],
      [canDraftAgreements(), 'Generate agreement', 'Create and send an agreement', 'pen', async () => (await import('./views/agreements.js')).newAgreement()],
      [ce, 'Document expiry', 'Set a document expiry reminder', 'bell', () => crm.editKeyDate()]]],
    ['Assessment & intake', 'clipboard', 'green', [[can('intake.view'), 'New assessment', 'Create an eligibility assessment', 'clipboard', () => (location.hash = '#/assessments/new')],
      [can('pathway.edit'), 'Pathway assessment', 'Evaluate immigration pathways', 'route', async () => (await import('./views/pathways.js')).startPathway()],
      [owner, 'Client intake', 'Start a client file from documents (AI)', 'note', () => (location.hash = '#/intake')]]],
    ['Financial', 'coins', 'amber', [[fm, 'New invoice', 'Create an invoice for a client', 'file', () => fin.newInvoice()], [fm, 'Receive payment', 'Record a client payment', 'wallet', () => fin.receivePayment()],
      [fm, 'Retainer into trust', 'Deposit client funds to trust', 'lock', () => fin.trustTxn('deposit')], [fm, 'Expense', 'Add a business expense', 'briefcase', () => fin.newExpense()]]],
    ['Books', 'bank', 'purple', [[fm, 'Bill', 'Record a bill to pay', 'note', () => fin.newBill()], [fm, 'Bank transfer', 'Record a bank transfer', 'bank', () => fin.newTransfer()],
      [fm, 'Journal entry', 'Add an accounting journal entry', 'book', () => fin.newJournal()]]],
  ].map(([t, ic, tone, items]) => [t, ic, tone, items.filter((x) => x[0])]).filter(([, , , items]) => items.length);
  if (!sections.length) { btn.remove(); return; }
  btn.onclick = (e) => {
    e.stopPropagation();
    const old = document.querySelector('.newmenu'); if (old) return old.remove();
    const d = document.createElement('div'); d.className = 'dropdown newmenu nm2';
    d.innerHTML = `<div class="nm2-h"><span class="nm2-x">${icon('plus')}</span><b>Create new</b><small>Quick actions to add new records to your practice</small></div>
      <div class="nm2-g">${sections.map(([t, ic, tone, items], si) => `<div class="nm2-s t-${tone}"><h4>${icon(ic)}${esc(t)}</h4>
        ${items.map(([, l, line, iic], i) => `<button data-s="${si}" data-i="${i}"><span class="nm2-i">${icon(iic)}</span><span><b>${esc(l)}</b><small>${esc(line)}</small></span></button>`).join('')}</div>`).join('')}</div>`;
    btn.parentElement.appendChild(d);
    d.onclick = (ev) => { ev.stopPropagation(); const t = ev.target.closest('[data-s]'); if (!t) return; d.remove(); sections[+t.dataset.s][3][+t.dataset.i][4](); };
    setTimeout(() => document.addEventListener('click', () => d.remove(), { once: true }));
  };
}

// Menu: the groups (Overview, IRCC, CRM…) are tabs along the top; the left side lists the pages of the chosen tab.
// Clicking a tab only changes the list; opening a page goes back to that page's own tab. Tabs show their counts.
let navPick = '', navLast = '';
function renderNav() {
  const cur = (location.hash.replace(/^#/, '') || '/').split('?')[0];
  const groups = [];
  for (const n of NAV) {
    if (n.group) { groups.push({ name: n.group, items: [] }); continue; }
    if (!n.show() || (isMarketingOnly() && !MARKETING_PAGES.has(n.path))) continue;
    groups[groups.length - 1].items.push(n);
  }
  const list = groups.filter((x) => x.items.length), isOn = (n) => cur === n.path || (n.path !== '/' && cur.startsWith(n.path + '/'));
  const here = list.find((g) => g.items.some(isOn)); if (here) navLast = here.name;   // e.g. My profile is in no tab: the last one stays
  const open = list.find((g) => g.name === navPick) || here || list.find((g) => g.name === navLast) || list[0];
  const tabs = document.getElementById('topTabs'), nav = document.getElementById('sbNav');
  const badge = (k, red) => (k ? `<span class="count${red ? ' red' : ''}">${k}</span>` : '');
  tabs.innerHTML = list.map((g) => {
    const waiting = g.items.filter((n) => n.count && Number(counts[n.count]));
    return `<button type="button" class="tt${g === open ? ' on' : ''}" data-g="${esc(g.name)}" aria-pressed="${g === open}"><span>${esc(g.name)}</span>${badge(waiting.reduce((t, n) => t + Number(counts[n.count]), 0), waiting.some((n) => n.red))}</button>`;
  }).join('');
  nav.innerHTML = !open ? '' : `<div class="sb-group sb-head">${esc(open.name)}</div>` + open.items.map((n) =>
    `<a class="sb-link${isOn(n) ? ' active' : ''}" href="#${n.path}"${isOn(n) ? ' aria-current="page"' : ''}>${icon(n.icon)}<span>${n.label}</span>${badge(n.count && counts[n.count], n.red)}</a>`).join('');
  tabs.onclick = (e) => {
    const t = e.target.closest('.tt'); if (!t) return;
    navPick = t.dataset.g; renderNav(); nav.scrollTop = 0;
    const b = [...tabs.children].find((x) => x.dataset.g === navPick); b?.focus({ preventScroll: true }); b?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (matchMedia('(max-width:900px)').matches) document.getElementById('sidebar').classList.add('open');   // phones: the list slides in
  };
  // The menu never scrolls sideways (a long label or a focused link could push it left and cut the headings off)
  nav.onscroll = () => { if (nav.scrollLeft) nav.scrollLeft = 0; };
  const side = document.getElementById('sidebar'); if (side) side.onscroll = () => { if (side.scrollLeft) side.scrollLeft = 0; };
  nav.onmouseover = (e) => {
    const a = e.target.closest('a.sb-link'); if (!a || a.dataset.pre) return; a.dataset.pre = '1';
    const path = a.getAttribute('href').slice(1), r = ROUTES.find(([re]) => re.test(path)); if (r) import(`./views/${r[1]}.js`).catch(() => {});
  };
}

export async function refreshCounts() {
  try {
    const me = state.profile.id;
    const soon = new Date(Date.now() + 2 * 86400000).toLocaleDateString('en-CA');
    const [s, u, cl, ar, pm, dl, bd, mt, ds, rp, dc, nt, ci, ka, et, mn, bw, im, ag] = await Promise.all([db.rpc('dashboard_stats'), db.rpc('chat_unread'),
      db.from('case_checklists').select('id', { count: 'exact', head: true }).eq('assigned_to', me).neq('stage', 'approved'),
      can('agreements.manage') ? db.from('agreements').select('id', { count: 'exact', head: true }).eq('status', 'draft').eq('reviewer_id', me).not('review_requested_at', 'is', null) : { count: 0 },
      can('crm.view') ? db.from('portal_messages').select('id', { count: 'exact', head: true }).eq('from_client', true).is('read_by_staff_at', null) : { count: 0 },
      can('crm.view') ? db.from('deadlines').select('id', { count: 'exact', head: true }).eq('done', false).lte('due_on', soon) : { count: 0 },
      can('settings.manage') ? db.from('business_documents').select('id', { count: 'exact', head: true }).lte('expires_on', new Date(Date.now() + 30 * 86400000).toLocaleDateString('en-CA')) : { count: 0 },
      db.from('meeting_attendees').select('meeting_id, meetings!inner(id)', { count: 'exact', head: true }).eq('user_id', me).is('read_at', null).eq('meetings.status', 'published').gte('meetings.starts_at', new Date(Date.now() - 2 * 3600e3).toISOString()),
      db.from('staff_agreements').select('id', { count: 'exact', head: true }).eq('profile_id', me).eq('status', 'sent').is('employee_signed_at', null),
      can('finance.manage') ? db.from('payments').select('id', { count: 'exact', head: true }).eq('receipt_pending', true) : { count: 0 },
      db.rpc('discussion_unread'),
      db.from('user_notifications').select('id, kind, title, body, link, created_at').eq('user_id', me).is('read_at', null).order('created_at', { ascending: false }).limit(20),
      can('staff.manage') || can('finance.manage') ? db.from('contractor_invoices').select('id', { count: 'exact', head: true }).eq('status', 'submitted') : { count: 0 },
      // Contractors (a contractor agreement, or an invoice already sent) get "My Invoices".
      state.isContractor ? { data: [1] } : db.from('staff_agreements').select('id').eq('profile_id', me).neq('status', 'void').eq('data->>kind', 'contractor').limit(1),
      can('finance.manage') ? db.from('etransfers').select('id', { count: 'exact', head: true }).eq('status', 'new') : { count: 0 },
      // meeting minutes posted that the person has not confirmed reading yet
      db.from('meeting_attendees').select('meeting_id, meetings!inner(id)', { count: 'exact', head: true }).eq('user_id', me).is('minutes_read_at', null).not('meetings.minutes_posted_at', 'is', null),
      // Work to bill: the owner sees charges waiting for approval; others, the charges assigned to them to prepare
      state.profile.role === 'owner' ? db.from('billing_charges').select('id', { count: 'exact', head: true }).eq('status', 'ready')
        : can('billing.prepare') ? db.from('billing_charges').select('id', { count: 'exact', head: true }).eq('status', 'todo').eq('assigned_to', me) : { count: 0 },
      // IRCC emails waiting for a client or to be logged
      can('crm.view') ? db.from('ircc_mail').select('id', { count: 'exact', head: true }).in('status', ['needs_client', 'linked']) : { count: 0 },
      // AI agent proposals waiting for the owner
      state.profile.role === 'owner' ? db.from('agent_proposals').select('id', { count: 'exact', head: true }).eq('status', 'pending') : { count: 0 }]);
    state.isContractor = state.isContractor || !!(ka.data || []).length;
    unreadComments = dc.data || []; myNotes = nt.data || [];
    counts = { ...(s.data || {}), chat_unread: (u.data || []).reduce((n, r) => n + Number(r.unread), 0), my_checklists: cl.count || 0, agr_review: ar.count || 0, portal_unread: pm.count || 0, deadlines_due: dl.count || 0, bizdocs_due: bd.count || 0, meetings_new: (mt.count || 0) + (mn.count || 0), docs_to_sign: ds.count || 0, receipts_pending: (rp.count || 0) + (et.count || 0), goal_comments: unreadComments.filter((x) => x.entity === 'goal').length, script_comments: unreadComments.filter((x) => x.entity === 'script').length, ci_new: ci.count || 0, bill_work: bw?.count || 0, ircc_mail: im?.count || 0, agent_waiting: ag?.count || 0 };
  } catch { counts = {}; }
  if (shellBuilt) {
    renderNav();
    const n = (counts.new_assessments || 0) + (counts.tasks_overdue || 0) + (counts.deadlines_due || 0) + unreadComments.length + myNotes.length, b = document.getElementById('bellN');
    if (b) { b.textContent = n > 9 ? '9+' : n; b.hidden = !n; }
  }
}
window.addEventListener('refresh-counts', refreshCounts);

function setupSearch() {
  const input = document.getElementById('gSearch'), box = document.getElementById('gResults');
  if (!isStaff()) { input.closest('.search').remove(); return; }
  let t, seq = 0;
  const q1 = (on, table, cols, filter, limit = 5) => (on ? db.from(table).select(cols).or(filter).limit(limit) : Promise.resolve({ data: [] }));
  input.oninput = () => {
    clearTimeout(t);
    const q = input.value.trim();
    if (q.length < 2) { box.hidden = true; return; }
    t = setTimeout(async () => {
      const my = ++seq, w = `%${q.replace(/[%_,()]/g, ' ').trim()}%`, crm = can('crm.view'), fin = can('finance.view');
      const flagged = crm ? matchFlags(await loadFlags(), { text: q }).slice(0, 6) : [];
      const [con, cas, com, inv, agr, ass, tsk, apt] = await Promise.all([
        q1(crm, 'contacts', 'id, full_name, email, phone, citizenship', `full_name.ilike.${w},email.ilike.${w},phone.ilike.${w},citizenship.ilike.${w}`, 6),
        q1(crm, 'cases', 'id, case_number, title, application_type, ircc_file_number, uci, contacts(full_name)', `case_number.ilike.${w},title.ilike.${w},application_type.ilike.${w},ircc_file_number.ilike.${w},uci.ilike.${w}`),
        q1(crm, 'companies', 'id, name', `name.ilike.${w}`),
        q1(fin, 'invoices', 'id, number, total, status, contacts(full_name)', `number.ilike.${w}`),
        q1(canDraftAgreements() || crm, 'agreements', 'id, number, title, status', `number.ilike.${w},title.ilike.${w}`),
        can('intake.view') ? db.from('intake_submissions').select('id, created_at, triage_level, contacts!inner(full_name)').ilike('contacts.full_name', w).limit(4) : { data: [] },
        q1(true, 'tasks', 'id, title, due_date', `title.ilike.${w}`, 4),
        q1(crm, 'appointments', 'id, title, starts_at', `title.ilike.${w}`, 3),
      ]);
      if (my !== seq) return;
      const group = (label, ico, rows, href, main, sub) => (rows || []).length ? `<div class="sr-g">${label}</div>` + rows.map((r) =>
        `<a href="${href(r)}">${icon(ico)}<span>${esc(main(r))}</span><small>${esc(sub(r) || '')}</small></a>`).join('') : '';
      const html = (flagged.length ? `<div class="sr-g" style="color:#B42318">⚑ Flagged</div>` + flagged.map((f) => `<a href="#/flags" style="background:rgba(180,35,24,.08)">${icon('alert')}<span><b style="color:#B42318">⚑ ${esc(f.name)}</b></span><small>${esc(REASON_LABEL[f.reason])}${f.notes ? ' · ' + esc(f.notes.slice(0, 60)) : ''}</small></a>`).join('') : '')
        + group('Clients', 'user', con.data, (r) => `#/contacts/${r.id}`, (r) => r.full_name, (r) => r.email || r.phone || r.citizenship)
        + group('Cases', 'folder', cas.data, (r) => `#/cases/${r.id}`, (r) => `${r.case_number} · ${r.title}`, (r) => r.contacts?.full_name || r.ircc_file_number)
        + group('Companies', 'briefcase', com.data, (r) => `#/companies/${r.id}`, (r) => r.name, () => '')
        + group('Invoices', 'dollar', inv.data, (r) => `#/invoices/${r.id}`, (r) => r.number, (r) => `${r.contacts?.full_name || ''} · ${r.status}`)
        + group('Agreements', 'file', agr.data, (r) => `#/agreements/${r.id}`, (r) => r.number, (r) => r.title)
        + group('Assessments', 'clipboard', ass.data, (r) => `#/assessments/${r.id}`, (r) => r.contacts?.full_name || 'Assessment', (r) => fmtDate(r.created_at))
        + group('Tasks', 'checksq', tsk.data, () => '#/tasks', (r) => r.title, (r) => (r.due_date ? 'Due ' + fmtDate(r.due_date) : ''))
        + group('Appointments', 'calendar', apt.data, () => '#/', (r) => r.title, (r) => fmtDate(r.starts_at));
      box.innerHTML = html || '<div style="padding:12px;color:var(--muted)">No matches</div>';
      box.hidden = false;
    }, 220);
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') { const a = box.querySelector('a'); if (a) { location.hash = a.getAttribute('href'); box.hidden = true; input.blur(); } } };
  box.onclick = (e) => { if (e.target.closest('a')) { box.hidden = true; input.value = ''; } };
  input.onblur = () => setTimeout(() => (box.hidden = true), 200);
  window.addEventListener('hashchange', () => { input.value = ''; box.hidden = true; });
}

async function route() {
  if (!shellBuilt) return;
  const path = (location.hash.replace(/^#/, '') || '/').split('?')[0];
  // "Open the dashboard on Today" (chosen on the Today page): only when the dashboard is first opened
  if (!route.started) { route.started = true; if (path === '/' && localStorage.getItem('gi_start') === 'today' && isStaff() && !isMarketingOnly()) { location.hash = '#/today'; return; } }
  const view = document.getElementById('view');
  document.getElementById('sidebar').classList.remove('open');
  const match = ROUTES.map(([re, mod, title]) => [path.match(re), mod, title]).find(([m]) => m);
  if (!match) { location.hash = '#/'; return; }
  // The marketing team member only works in marketing pages (no client information).
  if (isMarketingOnly() && !marketingAllowed(path) && path !== '/account') { location.hash = '#/marketing'; return; }
  const [m, mod, title] = match;
  { // Page title with the page's own menu icon (e.g. Contacts → people), in gold.
    const nav = NAV.filter((n) => n.path && n.path !== '/' && (path === n.path || path.startsWith(n.path + '/'))).sort((x, y) => y.path.length - x.path.length)[0];
    const sub = SUBTITLE[nav?.path] || (path === '/' ? SUBTITLE['/'] : SUBTITLE[path]) || '';
    document.getElementById('pageTitle').innerHTML = nav ? `<span class="pt-title">${icon(nav.icon)}<span class="pt-txt"><span>${esc(title)}</span>${sub ? `<small class="pt-sub">${esc(sub)}</small>` : ''}</span></span>` : esc(title);
  }
  { // Back button on every page except home. Pages visited in the Hub are remembered; with none, Back goes home.
    const home = isMarketingOnly() ? '/marketing' : '/', full = location.hash || '#/', st = route.stack = route.stack || [];
    if (st.length > 1 && st[st.length - 2] === full) st.pop(); else if (st[st.length - 1] !== full) st.push(full);
    if (st.length > 50) st.splice(0, st.length - 50);
    const bb = document.getElementById('backBtn');
    if (bb) { bb.hidden = path === home; bb.onclick = () => { if (st.length > 1) history.back(); else { st.length = 0; location.hash = '#' + home; } }; }
  }
  document.querySelector('.topbar').classList.toggle('tb-home', path === '/overview');
  document.querySelector('.main').classList.toggle('home', path === '/overview');
  document.title = `${title} · Graceful Practice Hub`;
  navPick = ''; renderNav();
  // Each visit renders into its own container, so a slow page that finishes after the user
  // has moved on writes into a detached element instead of over the current page.
  const seq = ++routeSeq;
  const host = document.createElement('div');
  // Placeholder outlines while the page loads (shown only if it takes more than a moment)
  host.innerHTML = '<div class="sk-page" aria-label="Loading"><div class="sk sk-bar"></div><div class="sk-grid"><div class="sk sk-card"></div><div class="sk sk-card"></div><div class="sk sk-card"></div></div><div class="sk sk-wide"></div></div>';
  view.replaceChildren(host);
  try {
    const page = await import(`./views/${mod}.js`);
    await page.render(host, m.slice(1), { setTitle: (t, html) => { if (seq !== routeSeq) return; const pt = document.getElementById('pageTitle'), keep = !html && pt.querySelector('.pt-txt > span'); if (keep) keep.textContent = t; else pt[html ? 'innerHTML' : 'textContent'] = t; } });
  } catch (e) {
    if (await healStaleModules(e)) return;
    host.innerHTML = `<div class="alert err">Something went wrong loading this page: ${esc(e.message)}</div>`;
    if (seq === routeSeq) fail(e);
  }
}
let routeSeq = 0;

// Right after a deploy the browser can hold an old cached copy of one module next to a new copy of another
// (GitHub Pages caches for 10 minutes), which breaks imports. Re-download every app script, then reload once.
async function healStaleModules(e) {
  if (!/does not provide an export|dynamically imported module|Importing a module script failed|error loading dynamically/i.test(e?.message || '')) return false;
  try { if (sessionStorage.getItem('gi_healed') > Date.now() - 60000) return false; sessionStorage.setItem('gi_healed', Date.now()); } catch { return false; }
  const urls = new Set(performance.getEntriesByType('resource').map((r) => r.name.split('#')[0]).filter((u) => /\/app\/js\/.+\.js(\?|$)/.test(u)));
  await Promise.all([...urls].map((u) => fetch(u, { cache: 'reload' }).catch(() => {})));
  location.reload();
  return true;
}

window.addEventListener('hashchange', () => { if (!/access_token|error_description/.test(location.hash)) route(); });
// Page errors are recorded for the owner (Practice Health), at most 5 per visit, so problems get fixed before anyone has to report them.
{ let sent = 0;
  const report = (message, detail) => {
    if (!state.profile?.id || sent >= 5 || /ResizeObserver|Script error|Load failed|NetworkError|Failed to fetch/i.test(message)) return; sent++;
    db.from('app_errors').insert({ user_id: state.profile.id, page: location.hash.split('?')[0].slice(0, 200), message: String(message).slice(0, 500), detail: String(detail || '').slice(0, 2000), browser: navigator.userAgent.slice(0, 200) }).then(() => {}, () => {});
  };
  window.addEventListener('error', (e) => report(e.message, `${e.filename || ''}:${e.lineno || ''} ${e.error?.stack || ''}`));
  window.addEventListener('unhandledrejection', (e) => report(e.reason?.message || String(e.reason), e.reason?.stack));
  // Server functions that said no (AI, email, files…), with the message the person saw
  window.addEventListener('gi-fn-error', (e) => report(`${e.detail.name} (${e.detail.status}): ${e.detail.error || 'no message'}`, 'function call'));
}
window.addEventListener('auth-changed', () => { shellBuilt = false; boot(); });
db.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') { shellBuilt = false; showLogin(); }
  // The code screen (auth.js showCode) sets its own password, so it ignores this event.
  if (event === 'PASSWORD_RECOVERY' && !window.__giCodeFlow) { sessionStorage.setItem('gi_auth_kind', 'recovery'); showSetPassword('recovery'); }
});

boot().catch(fail);

// ── House style: every table's column headings get the matching icon (as on Contacts), on every page, including lists that load later ──
const TH_ICON = [
  [/deadline/i, 'clock'], [/phone|mobile/i, 'phone'], [/e-?mail/i, 'mail'],
  [/\b(when|date|added|due|sent|signed|created|updated|opened|issued|expires|expiry|last|submitted|decision|received|period|month)\b/i, 'calendar'],
  [/\b(status|stage|state)\b/i, 'layers'], [/\b(owner|who|assigned|reviewer|prepared by|by)\b/i, 'user'],
  [/\b(total|amount|balance|paid|fee|fees|price|rate|debit|credit|value|gst|tax|due amount)\b/i, 'coins'],
  [/^(no\.?|number|#|invoice|quote|receipt)$/i, 'hash'], [/\b(action|activity)\b/i, 'pulse'], [/\b(priority|triage)\b/i, 'award'],
  [/\b(case|application|file)\b/i, 'briefcase'], [/\b(client|contact|name|person|staff|employee|vendor|payer|company|member)\b/i, 'users'],
  [/\b(record|document|agreement|letter|form|checklist)\b/i, 'file'], [/\b(detail|details|note|notes|description|memo|subject|summary)\b/i, 'note'],
  [/\b(type|category|program|service|kind|account|method)\b/i, 'layers'], [/\b(country|citizenship|location)\b/i, 'globe'],
];
const LABEL_ICON = [
  [/e-?mail/i, 'mail'], [/phone|mobile|telephone/i, 'phone'], [/address|city|province|postal|country|location/i, 'pin'], [/date|day|deadline|due|expires|valid until|start|end/i, 'calendar'],
  [/licen[cs]e|college id|uci|passport|number|no\.|reference|id\b/i, 'idcard'], [/gst|tax|fee|price|amount|rate|cost|cad|\$|balance|deposit|retainer|discount/i, 'coins'],
  [/name|client|person|staff|owner|assign|payer|sponsor|reviewer|who/i, 'user'], [/note|summary|description|details|reason|message|memo|comment|instructions/i, 'note'],
  [/status|stage|type|category|program|kind|role|method|model/i, 'layers'], [/language|website|url|link|web/i, 'globe'], [/alert|notify|remind/i, 'bell'],
  [/password|secret|key|access|permission/i, 'lock'], [/file|document|upload|attach|pdf/i, 'file'], [/time|hour|minute|length/i, 'clock'], [/priority/i, 'award'],
];
const HEAD_ICON = [[/deadline|calendar|appointment|schedule/i, 'calendar'], [/money|invoice|fee|price|payment|balance|trust|account|bank|ledger|tax|gst|expense|bill|quote/i, 'coins'],
  [/client|contact|people|team|staff|member/i, 'users'], [/agreement|letter|sign/i, 'pen'], [/document|file|form/i, 'file'], [/task|checklist|review/i, 'checksq'],
  [/email|mail|message|chat/i, 'mail'], [/setting|integration|business|detail/i, 'settings'], [/security|access|privacy|compliance|rule/i, 'shield'], [/report|chart|summary|overview/i, 'bars'],
  [/case|application|ircc/i, 'briefcase'], [/ai|assistant/i, 'sparkle']];
function decorateAll(root) {
  decorateTables(root);
  root.querySelectorAll('.field > label').forEach((l) => {
    if (l.dataset.dec || l.querySelector('svg,input,select')) return;
    l.dataset.dec = '1';
    const m = LABEL_ICON.find(([re]) => re.test(l.textContent)); if (m) l.insertAdjacentHTML('afterbegin', icon(m[1]));
  });
  root.querySelectorAll('.card-h > h3, .card-h > h2').forEach((h) => {
    if (h.dataset.dec || h.querySelector('svg')) return;
    h.dataset.dec = '1';
    const m = HEAD_ICON.find(([re]) => re.test(h.textContent)); h.insertAdjacentHTML('afterbegin', icon(m ? m[1] : 'layers'));
  });
  // Empty lists offer the page's main action right there.
  const main = root.querySelector(':scope > div > .toolbar .btn-primary, :scope > div > .toolbar .btn-gold, :scope > .toolbar .btn-primary, :scope > .toolbar .btn-gold');
  root.querySelectorAll('.empty').forEach((e) => {
    if (e.dataset.dec) return; e.dataset.dec = '1';
    if (main && !e.querySelector('.btn') && e.closest('.card') && !e.closest('#tabBody, .modal')) {
      const b = document.createElement('button'); b.className = 'btn btn-gold empty-cta'; b.innerHTML = main.innerHTML; b.onclick = () => main.click(); e.appendChild(b);
    }
  });
}
function decorateTables(root) {
  root.querySelectorAll('table.t thead th').forEach((th) => {
    if (th.dataset.dec || th.children.length) return;
    th.dataset.dec = '1';
    const txt = th.textContent.trim(); if (!txt) return;
    const m = TH_ICON.find(([re]) => re.test(txt)); if (!m) return;
    th.innerHTML = `<span class="th-i">${icon(m[1])}${esc(txt)}</span>`;
  });
}
{ let pending = false;
  new MutationObserver(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; const v = document.getElementById('view'); if (v) decorateAll(v); }); })
    .observe(document.documentElement, { childList: true, subtree: true }); }
