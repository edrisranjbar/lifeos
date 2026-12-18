/** Leave native modals out of the top layer while a retained route is hidden.
 * Their inputs and draft controller remain mounted, including after Back.
 */
export function retainRouteDialogs(root: HTMLElement) {
  const saved = new Set<HTMLDialogElement>()
  const entries = Array.from(root.querySelectorAll<HTMLDialogElement>('dialog')).map(dialog => {
    const ownClose = Object.getOwnPropertyDescriptor(dialog, 'close')
    const nativeClose = dialog.close.bind(dialog)
    Object.defineProperty(dialog, 'close', {
      configurable: true,
      // A save/cancel completing while hidden should not reopen its modal.
      value(value?: string) { saved.delete(dialog); dialog.removeAttribute('data-lifeos-draft'); if (arguments.length) nativeClose(value); else nativeClose() },
    })
    return { dialog, ownClose, nativeClose }
  })
  return {
    suspend() {
      for (const popover of root.querySelectorAll<HTMLElement>('[popover]')) {
        if (popover.matches(':popover-open')) popover.hidePopover()
      }
      // Close the uppermost modal first, keeping the original stacking order.
      for (const {dialog, nativeClose} of [...entries].reverse()) {
        if (dialog.open) { saved.add(dialog); dialog.setAttribute('data-lifeos-draft', ''); nativeClose() }
      }
    },
    restore() {
      for (const {dialog} of entries) {
        if (saved.has(dialog) && !dialog.open) dialog.showModal()
        dialog.removeAttribute('data-lifeos-draft')
      }
      saved.clear()
    },
    hasSuspended() { return saved.size > 0 },
    dispose() {
      saved.clear()
      for (const {dialog, ownClose, nativeClose} of [...entries].reverse()) {
        dialog.removeAttribute('data-lifeos-draft')
        if (dialog.open) nativeClose()
        if (ownClose) Object.defineProperty(dialog, 'close', ownClose)
        else Reflect.deleteProperty(dialog, 'close')
      }
    },
  }
}
