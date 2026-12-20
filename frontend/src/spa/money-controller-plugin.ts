// @ts-nocheck -- Vite plugin executes in Node; frontend tsconfig has DOM types only.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const ledger = ['state','ui','import','actions','modals','render','script']
export function moneyControllers(): Plugin {
  return {
    name: 'lifeos-money-controllers',
    resolveId(id) { return id === 'virtual:lifeos-finance-controller' ? '\0'+id : null },
    load(id) {
      if (id !== '\0virtual:lifeos-finance-controller') return null
      const root = new URL('../../../public_html/', import.meta.url)
      const read = (file: string) => {
        const path = fileURLToPath(new URL(file, root))
        this.addWatchFile(path)
        return readFileSync(path, 'utf8')
      }
      const financeRead = (name: string) => read('finance/assets/scripts/'+name+'.js').replace(/\bon(click|change|input)="/g,'data-finance-$1="')
      const handlerNames = 'clearAllData closeModal exportToExcel gotoPeriod importBudgetSheets importFromSheet openAddBudgetModal openAddExpenseModal openAddIncomeModal openImportModal openSettingsModal pickCategoryIcon printLedger saveNewBudget saveNewExpense saveNewIncome setAppTheme handleFileSelect selectFinancePeriod toggleBudgetLimit openEditBudgetModal openEditIncomeModal openEditExpenseModal deleteIncome deleteExpense'.split(' ')
      return `export async function mountMoney(scope) {
const {document, location, addEventListener, dispatchEvent, setInterval, setTimeout, clearTimeout, MutationObserver} = scope
await window.appStorageReady;
const lifeOsNativeLedger = scope.nativeLedger;
const lifeOsFinanceLedgerBridge = (() => {
${ledger.map(financeRead).join('\n;\n')}
scope.register({${handlerNames.join(',')}});
return { switchPeriod };
})();
await (async () => {
${financeRead('obligations')}
})();

}`
    },
  }
}
