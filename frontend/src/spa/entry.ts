// Keep the workspace behind a Vite-managed dynamic import. With a JS entry,
// static CSS is extracted but has no HTML entry to add its stylesheet links.
export async function mountSpa(): Promise<void> {
  const workspace = await import('./main')
  await workspace.mountSpa()
}
