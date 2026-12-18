import { afterEach, describe, expect, it, vi } from 'vitest'
import { Fragment, h, render } from 'vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const files = file => readFileSync(resolve(process.cwd(),'tests/fixtures/standalone/public_html',file),'utf8')
const identity = (text, args = {}) => text.replace(/\{([^}]+)\}/g, (_, key) => args[key] ?? '')
const vue = { Fragment, h, render }
const id = value => document.getElementById(value)
const tests = [['Vue', vue], ['plain DOM fallback', undefined]]
function page(path) {
  document.body.innerHTML = new DOMParser().parseFromString(files(path),'text/html').body.innerHTML
}
function boot(runtime) {
  window.lifeOsVue = runtime
  window.lifeOsI18n = {
    t:identity, number:value=>String(value), date:date=>date.toISOString().slice(0,10),
    locale:()=> 'en-US', markup:value=>value, lang:()=> 'fa', languages:[{code:'en',name:'English'},{code:'fa',name:'فارسی'}],
  }
  window.lifeOsDates = { day:()=> '2026-10-19', timezone:()=> 'UTC', defaultTimezone:()=> 'UTC', timezoneKey:'tz', calendarKey:'cal' }
  window.lifeOsHtml = { escapeHtml: text => String(text).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]) }
  window.appStorageReady = Promise.resolve()
  const storage = {
    getItem:vi.fn(() => null), setItem:vi.fn(), sync:vi.fn(async () => {}), flush:vi.fn(async () => {}),
  }
  vi.stubGlobal('appStorage',storage)
  return storage
}
afterEach(()=>{
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe.each(tests)('%s finance view', (_, runtime) => {
  it('keeps expense order, selected period, totals, printing and edit targets', () => {
    const storage = boot(runtime)
    page('finance/index.html')
    const fund = {id:'open',label:'Uncapped',target:0,unlimited:true}
    const spend = {id:`s'"`,categoryId:'food',desc:'<b>actual text</b>',amount:150,dateISO:'2026-10-18'}
    const income = {id:`i'"`,name:'Salary',amount:125}
    const sample = {
      categories:[{id:'food',label:'Meals',target:100},fund],
      expenses:[spend,{id:'s2',categoryId:'open',desc:'Investment',amount:50,dateISO:'2026-10-19'}],
      incomes:[income],
    }
    const edit = vi.fn()
    const src = ['state','ui','actions','render'].map(s=>files('finance/assets/scripts/'+s+'.js')).join('\n')
    new Function('sample','edit',src+`
      state=sample;
      activePeriod='2026 "Oct"';
      periods={'2026 "Oct"':sample,Previous:sample};
      renderCharts=()=>{};
      const openEditIncomeModal = edit;
      render();
    `)(sample,edit)
    expect(id('metricIncome').textContent).toBe('125')
    expect(id('metricSpent').textContent).toBe('200')
    expect(id('metricBalance').textContent).toBe('−75')
    expect(id('metricBudget').textContent).toBe('100')
    expect(id('periodSelect').value).toBe('2026 "Oct"')
    expect([...id('txBody').rows].map(row=>row.dataset.expenseId)).toEqual(['s2',spend.id])
    expect(id('txBody').querySelector('.tx-desc b')).toBeNull()
    expect(id('txBody').textContent).toContain(spend.desc)
    expect(id('budgetSummary').textContent).toContain('150%')
    expect(id('budgetSummary').textContent).toContain('Unlimited category spending50')
    expect([...id('printBudgetBody').rows].map(row=>[...row.cells].map(cell=>cell.textContent))).toEqual([
      ['Meals','100','150','−50','150%'],['Uncapped','Unlimited','50','—','—'],
    ])
    id('incomeList').querySelector('button').click()
    expect(id('activeContextMenu')).not.toBeNull()
    id('activeContextMenu').querySelector('button').click()
    expect(edit).toHaveBeenCalledWith(income.id)
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('selects a category by keyboard without changing the saved ledger',()=>{
    const storage = boot(runtime)
    page('finance/index.html')
    const nativeScroll = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = vi.fn()
    try {
      const categories = [{id:'home',label:'Home',target:100},{id:`meal'"_`,label:'Meals <quick>',target:200}]
      const source = ['state','ui','actions','modals'].map(s=>files('finance/assets/scripts/'+s+'.js')).join('\n')
      new Function('categories',source+`
state.categories=categories;openAddExpenseModal();`)(categories)
      id('expenseCategory-trigger').click()
      const search=document.querySelector('.category-search input')
      search.value='meals'
      search.dispatchEvent(new Event('input',{bubbles:true}))
      const list=id('expenseCategory-options')
      expect(list.querySelectorAll('[role=option]')).toHaveLength(1)
      expect(list.textContent).toContain('Meals <quick>')
      search.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}))
      expect(search.getAttribute('aria-activedescendant')).toBe('expenseCategory-options-0')
      search.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))
      expect(id('expenseCategory').value).toBe(categories[1].id)
      expect(document.activeElement).toBe(id('expenseCategory-trigger'))
      expect(storage.setItem).not.toHaveBeenCalled()
    } finally { HTMLElement.prototype.scrollIntoView = nativeScroll }
  })

  it('renders debts and opens a payment with existing ledger choices', async()=>{
    const storage = boot(runtime)
    page('finance/index.html')
    const occurrence = {
      id:'rent:2026-10-19', planId:'rent', date:'2026-10-19', direction:'debt', type:'once',
      title:'Rent <test>', amount:400, status:'due', decision:{status:'open'}, overdue:false,
    }
    const ledger = {Current:{categories:[{id:'housing',label:'Housing'}],
      expenses:[{id:'rent-entry',amount:400,date:'19 Oct',desc:'Rent'}, {id:'wrong-amount',amount:401}],incomes:[]}}
    storage.getItem.mockImplementation(key=>key === 'daramd_periods_v1'? JSON.stringify(ledger):null)
    const totals = {scheduled:400,committed:400,paid:0,remaining:400,skipped:0,overdue:0,carryOver:0,later:0}
    const payload={data:{end:'2026-10-31',upcomingEnd:'2026-11-07',plans:[],occurrences:[occurrence],upcoming:[],totals}}
    const request = vi.fn(async () => ({ok:true,json:async()=>payload}))
    const bind = new (Object.getPrototypeOf(async function(){}).constructor)('fetch','setInterval',
      files('finance/assets/scripts/obligations.js'))
    await bind(request,()=>{})
    expect(id('obList').textContent).toContain('Rent <test>')
    expect(id('obStats').textContent).toContain('400')
    expect(id('obTab-debt').textContent).toContain('400 Toman')
    // jsdom does not provide modal behaviour in all supported versions.
    id('obPayDialog').showModal = vi.fn()
    id('obList').querySelector('button[data-pay]').click()
    expect(id('obPayDialog').showModal).toHaveBeenCalled()
    expect(id('obPayCategory').value).toBe('housing')
    id('obPayMode').value='link'
    id('obPayMode').dispatchEvent(new Event('change'))
    expect([...id('obPayEntry').options].map(option=>option.value)).toEqual(['','rent-entry'])
    expect(id('obPaySummary').textContent).toContain('Rent <test>')
    expect(request).toHaveBeenCalledTimes(1)
  })
})

describe.each(tests)('%s settings view', (_, runtime)=>{
  it('renders localized preferences and admins without changing the user endpoint',async()=>{
    boot(runtime)
    page('settings/index.html')
    vi.stubGlobal('lifeOsCurrency',{
      list:[{name:'Toman',unit:'Toman',code:'IRT'}],current:()=>({code:'IRT'}),KEY:'currency',
    })
    const requests=vi.fn(async url=>{
      const data=url.startsWith('/credentials')?{csrf:'t',username:'Edi',user_id:1,role:'admin'}:
        url.startsWith('/users')?{csrf:'t',current_user_id:1,users:[{id:1,username:'Edi',role:'admin',active:true},{id:2,username:'<new>',role:'member',active:false}]}:
        {data:{providers:[{id:'openrouter',name:'OpenRouter'}],imap:{},ai:{provider:''},connected:false}}
      return {ok:true,json:async()=>data}
    })
    vi.stubGlobal('fetch',requests)
    /// Keep the real bootstrap; stub only the independent notifications module.
    new Function(files('settings/app.js').replace("import('/assets/due-alerts.js?v=workspace-dates-1')","Promise.reject()"))()
    await vi.waitFor(()=>expect(id('usersList').querySelectorAll('.user-row')).toHaveLength(2))
    expect(id('accountCount').textContent).toBe('2')
    expect(id('people').hidden).toBe(false)
    expect(id('usersList').textContent).toContain('<new>')
    expect(id('usersList').querySelector('new')).toBeNull()
    expect([...id('usersList').querySelectorAll('button')].map(b=>b.getAttribute('aria-label'))).toEqual(['Manage <new>'])
    expect(id('language').value).toBe('fa')
    expect(id('currency').value).toBe('IRT')
    expect([...id('aiProvider').options].map(option=>option.value)).toEqual(['','openrouter'])
    expect(requests.mock.calls.every(([, options])=>options?.method!=='POST')).toBe(true)
  })
})
