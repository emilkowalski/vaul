import type { Demo, Framework, Mount, MountedDemo } from './demo.js';
import { examples } from './examples.js';

const load = (path: string) => import(path);
const { default: list }: { default: Framework[] } = await load('./frameworks.js');
const frameworks = Object.fromEntries(list.map((item) => [item.id, item]));
const node = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const example = node<HTMLSelectElement>('example');
const events = node('events');
const target = node('mount');
const choices = node('frameworks');
const url = new URL(location.href);
function selection(key: string, values: object, fallback: string) {
  const value = url.searchParams.get(key);
  return value && Object.hasOwn(values, value) ? value : fallback;
}
let framework = selection('framework', frameworks, list[0].id);
let current = selection('example', examples, 'basic');
let mounted: MountedDemo | undefined;
let generation = 0;

for (const { id: value, label: name } of list) {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'framework';
  input.value = value;
  input.checked = value === framework;
  // Unlike change, click also fires for the current framework, which mounts it again.
  input.onclick = () => {
    framework = value;
    void show();
  };
  label.append(input, name);
  choices.append(label);
}
for (const [value, demo] of Object.entries(examples)) {
  example.add(new Option(demo.heading, value));
  const button = document.createElement('button');
  button.textContent = demo.heading;
  button.value = value;
  button.onclick = () => {
    current = value;
    void show();
  };
  document.querySelector('nav')!.append(button);
}
example.onchange = () => {
  current = example.value;
  void show();
};
node('clear').onclick = () => events.replaceChildren();
node('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    node('copy').textContent = 'Copied';
    setTimeout(() => {
      node('copy').textContent = 'Copy link';
    }, 1500);
  } catch {
    window.prompt('Copy the link to this example', location.href);
  }
};

function log(message: string) {
  const li = document.createElement('li');
  li.textContent = message;
  events.prepend(li);
  if (events.childElementCount > 12) events.lastElementChild!.remove();
}

async function show() {
  const serial = ++generation;
  const key = current;
  const data = examples[key];
  const renderer = framework;
  url.searchParams.set('framework', renderer);
  url.searchParams.set('example', key);
  history.replaceState(null, '', url);
  example.value = key;
  for (const button of document.querySelectorAll('nav button')) {
    if ((button as HTMLButtonElement).value === key) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
  mounted?.destroy();
  mounted = undefined;
  events.replaceChildren();
  target.setAttribute('aria-busy', 'true');
  target.removeAttribute('data-error');
  const host = document.createElement('div');
  target.replaceChildren(host);
  document.body.dataset.example = key;
  document.body.dataset.framework = renderer;
  document.title = data.heading + ' · ' + frameworks[renderer].label + ' · Vaul';
  node('runtime').textContent = frameworks[renderer].package;
  node('heading').textContent = data.heading;
  node('guide').textContent = data.description;
  node('driver').textContent = 'Ready';
  const record = (message: string) => {
    if (serial === generation) log(message);
  };
  let dragged = false;
  const demo: Demo = {
    ...data,
    options: {
      ...data.options,
      onOpenChange(open, details) {
        if (serial !== generation) return;
        const refuse = !open && key === 'refused' && details.reason !== 'close-press';
        record((open ? 'Open' : refuse ? 'Refused' : 'Close') + ' · ' + details.reason);
        if (!refuse && data.options.open !== undefined) update({ open });
      },
      onClose: () => record('Closed'),
      onAnimationEnd(open) {
        if (serial !== generation) return;
        record(open ? 'Opening finished' : 'Exit finished');
        if (open)
          node('driver').textContent =
            document.querySelector<HTMLElement>('[data-testid="content"]')?.dataset.driver ?? '';
      },
      onDismissAttempt: (details) => record('Dismiss blocked · ' + details.reason),
      onSnapPointChange: (point, details) => record('Snap ' + point + ' · ' + details.reason),
      setActiveSnapPoint(point) {
        if (key === 'controlled') update({ activeSnapPoint: point });
      },
      ...(key === 'callbacks' && {
        onDrag() {
          if (!dragged) record('Drag started');
          dragged = true;
        },
        onRelease(_, open) {
          record('Released · ' + (open ? 'open' : 'closed'));
          dragged = false;
        },
      }),
    },
  };
  function update(patch: Partial<Demo['options']>) {
    if (serial !== generation) return;
    demo.options = { ...demo.options, ...patch };
    mounted?.update({ ...demo });
  }
  try {
    const { mount }: { mount: Mount } = await load(frameworks[renderer].module);
    if (serial !== generation) return;
    const instance = await mount(host, demo);
    if (serial !== generation) {
      instance.destroy();
      return;
    }
    mounted = instance;
    target.setAttribute('aria-busy', 'false');
  } catch (error) {
    if (serial !== generation) return;
    target.dataset.error = String(error);
    target.setAttribute('aria-busy', 'false');
    target.textContent = 'Could not load ' + frameworks[renderer].label + '. Reload the page to try again.';
    console.error(error);
  }
}

void show();
