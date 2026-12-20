// @ts-nocheck -- Vite plugin executes in Node; frontend tsconfig has DOM types only.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const ledger = ['state','ui','import','actions','modals','render','script']
export function moneyControllers(): Plugin {
  return {
    name: 'lifeos-money-controllers',
    resolveId(id) { return /^virtual:lifeos-(finance|settings)-controller$/.test(id) ? '\0'+id : null },
    load(id) {
      if (!/^\0virtual:lifeos-(finance|settings)-controller$/.test(id)) return null
      const root = new URL('../../../public_html/', import.meta.url)
      const read = (file: string) => {
        const path = fileURLToPath(new URL(file, root))
        this.addWatchFile(path)
        return readFileSync(path, 'utf8')
      }
      const settings = id.endsWith('settings-controller')
      const financeRead = (name: string) => read('finance/assets/scripts/'+name+'.js').replace(/\bon(click|change|input)="/g,'data-finance-$1="')
      const handlerNames = 'clearAllData closeModal exportToExcel gotoPeriod importBudgetSheets importFromSheet openAddBudgetModal openAddExpenseModal openAddIncomeModal openImportModal openSettingsModal pickCategoryIcon printLedger saveNewBudget saveNewExpense saveNewIncome setAppTheme handleFileSelect selectFinancePeriod toggleBudgetLimit'.split(' ')
      return `export async function mountMoney(scope) {
const {document, location, addEventListener, dispatchEvent, setInterval, setTimeout, clearTimeout, MutationObserver} = scope
await window.appStorageReady;
${settings ? read('settings/app.js').replace("import('/assets/due-alerts.js?v=workspace-dates-1')","import(/* @vite-ignore */ new URL('/assets/due-alerts.js?v=workspace-dates-1', window.location.origin).href)") : `
const lifeOsFinanceLedgerBridge = (() => {
${ledger.map(financeRead).join('\n;\n')}
scope.register({${handlerNames.join(',')}});
return { switchPeriod };
})();
await (async () => {
${financeRead('obligations')}
})();
`}
}`
    },
  }
}
