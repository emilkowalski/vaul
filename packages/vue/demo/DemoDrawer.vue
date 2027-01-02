<script setup lang="ts">
import type { Demo } from '@vaul/conformance';
import { Drawer } from '@vaul/vue';
import DemoLate from './DemoLate.vue';

const { demo, prefix = '' } = defineProps<{ demo: Demo; prefix?: string }>();
</script>

<template>
  <Drawer.Root v-bind="demo.options">
    <Drawer.Trigger class="demo-trigger" :data-testid="prefix + 'trigger'">{{ demo.trigger }}</Drawer.Trigger>
    <DemoLate v-if="demo.late" :register="demo.late" />
    <Drawer.Portal :force-mount="demo.forceMount">
      <Drawer.Overlay class="demo-overlay" :data-testid="prefix + 'overlay'" />
      <Drawer.Content v-bind="demo.content" class="demo-content" :data-testid="prefix + 'content'">
        <Drawer.Handle :prevent-cycle="demo.preventCycle" :data-testid="prefix + 'handle'" />
        <div class="demo-body" :tabindex="demo.list ? 0 : undefined" :data-testid="prefix + 'scroller'">
          <Drawer.Title class="demo-title">{{ demo.heading }}</Drawer.Title>
          <Drawer.Description class="demo-description">{{ demo.description }}</Drawer.Description>
          <div v-if="demo.noDrag" data-vaul-no-drag="" :data-testid="prefix + 'no-drag'">Drag here to select text</div>
          <ol v-if="demo.list" class="demo-list">
            <li v-for="(item, index) in demo.list" :key="index">{{ item }}</li>
          </ol>
          <button v-if="demo.onPress" type="button" :data-testid="prefix + 'action'" @click="demo.onPress">
            Press
          </button>
          <input v-if="demo.input" class="demo-input" aria-label="Note" placeholder="Write a note" />
          <DemoDrawer v-if="demo.nested" :demo="demo.nested" :prefix="prefix + 'nested-'" />
        </div>
        <Drawer.Close class="demo-close" :data-testid="prefix + 'close'">Close</Drawer.Close>
      </Drawer.Content>
    </Drawer.Portal>
  </Drawer.Root>
</template>
