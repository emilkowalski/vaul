<script lang="ts">
  import { part, pressEvents } from './context.svelte.js';
  import type { TriggerProps } from './types.js';

  let {
    disabled,
    focusableWhenDisabled,
    payload,
    shortcut,
    onclick,
    onkeydown,
    onkeyup,
    children,
    ref = $bindable(),
    ...attrs
  }: TriggerProps = $props();
  const events = pressEvents<HTMLButtonElement>(() => ({ onclick, onkeydown, onkeyup }));
  const trigger = part('trigger', () => ({ disabled, focusableWhenDisabled, payload, shortcut }));
</script>

<button
  type="button"
  {...attrs}
  disabled={disabled && !focusableWhenDisabled}
  bind:this={ref}
  {@attach events}
  {@attach trigger}
>
  {@render children?.()}
</button>
