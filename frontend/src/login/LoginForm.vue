<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps<{ csrf: string; redirect: string; error: string }>()
const submitting = ref(false)

function submit(event: SubmitEvent) {
  if (submitting.value) {
    event.preventDefault()
    return
  }
  // Keep the normal POST, form validation, password managers and server
  // redirects; Vue only owns rendering and submission feedback.
  submitting.value = true
}

function resetSubmission() { submitting.value = false }
onMounted(() => window.addEventListener('pageshow', resetSubmission))
onBeforeUnmount(() => window.removeEventListener('pageshow', resetSubmission))
</script>

<template>
  <h1 class="text-center">Welcome</h1>
  <div v-if="error" class="error" role="alert">{{ error }}</div>
  <form action="/login.php" method="post" :aria-busy="submitting ? 'true' : undefined" @submit="submit">
    <input type="hidden" name="_token" :value="csrf">
    <input type="hidden" name="redirect" :value="redirect">
    <label for="username">Username</label>
    <input id="username" name="username" autocomplete="username" required>
    <label for="password">Password</label>
    <input id="password" type="password" name="password" autocomplete="current-password" required>
    <button type="submit" :disabled="submitting">{{ submitting ? 'Signing in…' : 'Sign in' }}</button>
  </form>
</template>
