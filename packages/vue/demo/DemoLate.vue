<script setup lang="ts">
import { ref } from 'vue';

const { register } = defineProps<{ register: (show: (shown: boolean) => void) => void }>();
const shown = ref(false);
register((next) => (shown.value = next));
</script>

<template>
  <p v-if="shown" data-testid="late">Late</p>
</template>
