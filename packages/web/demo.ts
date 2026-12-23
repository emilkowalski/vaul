import type { Demo, Mount, MountedDemo } from '@vaul/conformance';
import { Drawer } from '@vaul/web';

function drawer(target: HTMLElement, initial: Demo, prefix = ''): MountedDemo {
  const root = new Drawer.Root();
  const trigger = new Drawer.Trigger();
  const portal = new Drawer.Portal();
  const overlay = new Drawer.Overlay();
  const content = new Drawer.Content();
  const handle = new Drawer.Handle();
  const body = document.createElement('div');
  const title = new Drawer.Title();
  const description = new Drawer.Description();
  const close = new Drawer.Close();

  trigger.element.className = 'demo-trigger';
  trigger.element.dataset.testid = prefix + 'trigger';
  overlay.element.className = 'demo-overlay';
  overlay.element.dataset.testid = prefix + 'overlay';
  content.element.className = 'demo-content';
  content.element.dataset.testid = prefix + 'content';
  handle.element.dataset.testid = prefix + 'handle';
  body.className = 'demo-body';
  body.dataset.testid = prefix + 'scroller';
  title.element.className = 'demo-title';
  description.element.className = 'demo-description';
  close.element.className = 'demo-close';
  close.element.dataset.testid = prefix + 'close';
  close.textContent = 'Close';

  body.append(title, description);
  content.append(handle, body, close);
  portal.append(overlay, content);
  root.append(trigger, portal);

  const noDrag = document.createElement('div');
  noDrag.dataset.vaulNoDrag = '';
  noDrag.dataset.testid = prefix + 'no-drag';
  noDrag.textContent = 'Drag here to select text';
  const list = document.createElement('ol');
  list.className = 'demo-list';
  const action = document.createElement('button');
  action.type = 'button';
  action.dataset.testid = prefix + 'action';
  action.textContent = 'Press';
  const input = document.createElement('input');
  input.className = 'demo-input';
  input.setAttribute('aria-label', 'Note');
  input.placeholder = 'Write a note';
  const late = document.createElement('p');
  late.dataset.testid = 'late';
  late.textContent = 'Late';
  initial.late?.((shown) => (shown ? portal.before(late) : late.remove()));
  let nested: MountedDemo | undefined;

  function update(demo: Demo) {
    trigger.element.textContent = demo.trigger;
    title.element.textContent = demo.heading;
    description.element.textContent = demo.description;
    portal.forceMount = demo.forceMount;
    content.options = demo.content ?? {};
    handle.preventCycle = demo.preventCycle;

    if (demo.noDrag && !noDrag.parentNode) description.after(noDrag);
    if (!demo.noDrag) noDrag.remove();
    if (demo.list) {
      body.tabIndex = 0;
      if (!list.parentNode) (demo.noDrag ? noDrag : description).after(list);
      demo.list.forEach((text, index) => {
        const item = list.children[index] ?? list.appendChild(document.createElement('li'));
        if (item.textContent !== text) item.textContent = text;
      });
      while (list.children.length > demo.list.length) list.lastChild!.remove();
    } else {
      body.removeAttribute('tabindex');
      list.remove();
    }
    action.onclick = demo.onPress ?? null;
    if (demo.onPress && !action.parentNode) body.append(action);
    if (!demo.onPress) action.remove();
    if (demo.input && !input.parentNode) (demo.list ? list : demo.noDrag ? noDrag : description).after(input);
    if (!demo.input) input.remove();

    root.options = demo.options;
    if (!root.parentNode) target.append(root);

    if (demo.nested) {
      if (nested) nested.update(demo.nested);
      else nested = drawer(body, demo.nested, prefix + 'nested-');
    } else {
      nested?.destroy();
      nested = undefined;
    }
  }

  update(initial);
  return { update, destroy: () => root.remove() };
}

export const mount: Mount = drawer;
