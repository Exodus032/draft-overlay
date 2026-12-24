'use strict';

const $ = (id) => document.getElementById(id);
const CLIENT = { closed: 'Not running', idle: 'Waiting for champion select', draft: 'In champion select' };
const riotId = (a) => `${a.gameName}#${a.tagLine}`;

let view = null;
let filled = null; // account the fields were last filled from, so typing is never overwritten

function render(next) {
  view = next;
  const { account, detected } = view;
  if (!$('region').options.length) {
    $('region').append(...view.regions.map((r) => new Option(r.toUpperCase(), r)));
  }

  const source = account ?? detected;
  const key = source && riotId(source) + source.region;
  if (source && key !== filled && document.activeElement !== $('riot-id')) {
    filled = key;
    $('riot-id').value = riotId(source);
    $('region').value = source.region;
  }

  const other = detected && account && riotId(detected).toLowerCase() !== riotId(account).toLowerCase();
  $('detected').hidden = !other;
  if (other) $('detected').textContent = `Use ${riotId(detected)}, signed in to League`;

  $('games').textContent = view.loading ? 'Loading' : view.games ?? (account ? 'Not loaded' : 'No account yet');
  $('client').textContent = CLIENT[view.clientStatus];
  $('preview').textContent = view.preview ? 'Hide sample draft' : 'Show a sample draft';
  $('preview').disabled = !account || view.clientStatus === 'draft';
  if (view.error) message(view.error, true);
}

function message(text, bad = false) {
  $('message').textContent = text;
  $('message').className = bad ? 'bad' : '';
}

async function save() {
  $('save').disabled = true;
  message('Looking up the account');
  try {
    const problem = await draft.setAccount({ riotId: $('riot-id').value, region: $('region').value });
    message(problem ?? 'Saved, picks appear in your next champion select', Boolean(problem));
  } finally {
    $('save').disabled = false;
  }
}

draft.onView(render);
$('form').onsubmit = (e) => { e.preventDefault(); save(); };
$('detected').onclick = () => {
  $('riot-id').value = riotId(view.detected);
  $('region').value = view.detected.region;
  save();
};
$('preview').onclick = () => draft.setPreview(!view.preview);
