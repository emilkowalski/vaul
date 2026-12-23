import {
  ApplicationRef,
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  afterRenderEffect,
  booleanAttribute,
  inject,
  input,
  output,
  signal,
  untracked,
  type InputSignal,
  type OnChanges,
  type OnDestroy,
  type OnInit,
  type Signal,
} from '@angular/core';
import {
  createDrawer,
  type Binding,
  type Container,
  type ContentProps,
  type DialogProps,
  type DrawerDirection,
  type DrawerInstance,
  type DrawerState,
  type PartName,
  type PartProps,
  type SnapPoint,
} from '@vaul/core';

// An omitted input must keep the core default, especially for controlled state.
function optionalBoolean(value: boolean | string | null | undefined) {
  return value == null ? undefined : booleanAttribute(value);
}

function modalAttribute(value: boolean | string | null | undefined) {
  return value === 'trap-focus' ? value : optionalBoolean(value);
}

@Directive({
  selector: '[vaulRoot], [vaulNestedRoot]',
  exportAs: 'vaulRoot',
})
export class Root implements OnInit, OnChanges {
  private readonly parent = inject(Root, { optional: true, skipSelf: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly app = inject(ApplicationRef);

  readonly options = input<DialogProps>();
  readonly open = input(undefined, { transform: optionalBoolean });
  readonly defaultOpen = input(undefined, { transform: optionalBoolean });
  readonly dismissible = input(undefined, { transform: optionalBoolean });
  readonly modal = input(undefined, { transform: modalAttribute });
  readonly direction = input<DrawerDirection>();
  readonly snapPoints = input<SnapPoint[]>();
  readonly activeSnapPoint = input<SnapPoint | null>();
  readonly container = input<Container | null>();
  readonly controller = input<DialogProps['controller']>();
  readonly openChange = output<boolean>();
  readonly activeSnapPointChange = output<SnapPoint | null>();

  /** Available after Angular initializes the root inputs. */
  instance!: DrawerInstance;
  state!: Signal<DrawerState>;

  ngOnInit() {
    this.instance = createDrawer(this.props(), this.parent?.instance);
    const state = signal(this.instance.state);
    this.state = state.asReadonly();
    const unsubscribe = this.instance.subscribe((next) => state.set(next));
    this.destroyRef.onDestroy(() => {
      unsubscribe();
      this.instance.destroy();
    });
  }

  ngOnChanges() {
    this.instance?.update(this.props());
  }

  private props(): DialogProps {
    const options = this.options() ?? {};
    const activeSnapPoint = this.activeSnapPoint();
    const container = this.container();
    return {
      ...options,
      open: this.open() ?? options.open,
      defaultOpen: this.defaultOpen() ?? options.defaultOpen,
      dismissible: this.dismissible() ?? options.dismissible,
      modal: this.modal() ?? options.modal,
      direction: this.direction() ?? options.direction,
      snapPoints: this.snapPoints() ?? options.snapPoints,
      activeSnapPoint: activeSnapPoint === undefined ? options.activeSnapPoint : activeSnapPoint,
      container: container === undefined ? options.container : container,
      controller: this.controller() ?? options.controller,
      onOpenChange: (open, details) => {
        options.onOpenChange?.(open, details);
        if (details.canceled) return;
        this.openChange.emit(open);
        this.renderNow();
      },
      setActiveSnapPoint: (point) => {
        options.setActiveSnapPoint?.(point);
        this.activeSnapPointChange.emit(point);
        this.renderNow();
      },
    };
  }

  /**
   * Without zone.js, Angular renders in a later task. By then iOS no longer opens the keyboard for
   * a field the drawer focuses, and a snap point its owner accepted still looks refused. A
   * microtask is part of the same press, and never runs inside another change detection.
   */
  private renderNow() {
    queueMicrotask(() => {
      if (!this.app.destroyed) this.app.tick();
    });
  }
}

export { Root as NestedRoot };

@Directive()
abstract class Part<P extends PartName> implements OnDestroy {
  private readonly root = inject(Root);
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private binding?: Binding<P>;

  protected abstract readonly part: P;
  protected abstract props(): PartProps[P];

  constructor() {
    // Angular skips render hooks on the server. Only input signals should
    // cause updates, even if a callback reads other application signals.
    afterRenderEffect(() => {
      const props = this.props();
      untracked(() => {
        if (this.binding) this.binding.update(props);
        else this.binding = this.root.instance.bind(this.part, this.element.nativeElement, props);
      });
    });
  }

  ngOnDestroy() {
    this.binding?.destroy();
  }
}

@Directive({
  selector: 'button[vaulTrigger]',
  host: { type: 'button', '[attr.disabled]': "disabled() && !focusableWhenDisabled() ? '' : null" },
})
export class Trigger extends Part<'trigger'> {
  protected readonly part = 'trigger';
  readonly disabled = input(undefined, { transform: optionalBoolean });
  readonly focusableWhenDisabled = input(undefined, { transform: optionalBoolean });
  readonly payload = input<unknown>();
  readonly shortcut = input<string>();

  protected props() {
    return {
      disabled: this.disabled(),
      focusableWhenDisabled: this.focusableWhenDisabled(),
      payload: this.payload(),
      shortcut: this.shortcut(),
    };
  }
}

@Directive({ selector: '[vaulPortal]', host: { style: 'display: contents' } })
export class Portal extends Part<'portal'> {
  protected readonly part = 'portal';
  readonly container = input<Container | null>();
  readonly forceMount = input(undefined, { transform: optionalBoolean });

  protected props() {
    return { container: this.container(), forceMount: this.forceMount() };
  }
}

@Directive({ selector: '[vaulOverlay]', host: { hidden: '' } })
export class Overlay extends Part<'overlay'> {
  protected readonly part = 'overlay';
  readonly forceMount = input(undefined, { transform: optionalBoolean });

  protected props() {
    return { forceMount: this.forceMount() };
  }
}

@Directive({ selector: '[vaulContent]', host: { hidden: '' } })
export class Content extends Part<'content'> {
  protected readonly part = 'content';
  readonly options = input<ContentProps>();
  readonly forceMount = input(undefined, { transform: optionalBoolean });
  readonly keepMounted = input(undefined, { transform: optionalBoolean });
  readonly initialFocus: InputSignal<ContentProps['initialFocus']> = input<ContentProps['initialFocus']>();
  readonly finalFocus: InputSignal<ContentProps['finalFocus']> = input<ContentProps['finalFocus']>();

  protected props(): ContentProps {
    const options = this.options() ?? {};
    return {
      ...options,
      forceMount: this.forceMount() ?? options.forceMount,
      keepMounted: this.keepMounted() ?? options.keepMounted,
      initialFocus: this.initialFocus() ?? options.initialFocus,
      finalFocus: this.finalFocus() ?? options.finalFocus,
    };
  }
}

@Component({
  selector: 'button[vaulHandle], div[vaulHandle]',
  host: { '[attr.type]': "element.nativeElement.localName === 'button' ? 'button' : null" },
  template: '<span data-vaul-handle-hitarea="" aria-hidden="true"><ng-content /></span>',
})
export class Handle extends Part<'handle'> {
  protected readonly part = 'handle';
  readonly preventCycle = input(undefined, { transform: optionalBoolean });

  protected props() {
    return { preventCycle: this.preventCycle() };
  }
}

@Directive({ selector: '[vaulTitle]' })
export class Title extends Part<'title'> {
  protected readonly part = 'title';

  protected props() {
    return {};
  }
}

@Directive({ selector: '[vaulDescription]' })
export class Description extends Part<'description'> {
  protected readonly part = 'description';

  protected props() {
    return {};
  }
}

@Directive({ selector: 'button[vaulClose]', host: { type: 'button', '[attr.value]': 'value()' } })
export class Close extends Part<'close'> {
  protected readonly part = 'close';
  readonly value = input<string | number>();
  readonly action = input<PartProps['close']['action']>();

  protected props() {
    return { value: this.value(), action: this.action() };
  }
}
