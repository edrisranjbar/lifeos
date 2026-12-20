export type Dimension = { id: string; name: string; hint: string; color: string }
export type Goal = { id: string; title: string; category?: string; status?: string; deadline?: string; tasks?: {done: boolean}[] }
export type Habit = { id: string; name: string; category?: string }
export type Habits = { habits: Habit[]; logs: Record<string,string[]> }
export type Source = {goals: Goal[]}
export type Plan = { id: string; dimensionId: string; title: string; why?: string; goalIds?: string[]; habitIds?: string[]; status?: string; targetDate?: string | null; createdAt?: string; updatedAt?: string; taskKeys?: unknown }
export type Cadence = 'weekly' | 'monthly' | 'quarterly'
export type Note = { reflection: string; next: string }
export type Stats = { goals: Goal[]; habits: Habit[]; goalPct: number | null; habitPct: number | null; eligible: number; completed: number; missing: number }
export type Snapshot = Pick<Stats,'goalPct'|'habitPct'|'eligible'|'completed'> & { goals: number; habits: number; habitAvailable: boolean }
export type Review = { id: string; cadence: Cadence; date: string; createdAt: string; notes: Record<string,Note>; snapshot: Record<string,Snapshot> }
export type GrowthDocument = { version: 1; plans: Plan[]; reviews: Review[] }
export type PickerItem = { id: string; title: string; group?: string; missing?: boolean }
export type Translate = (key: string, values?: Record<string,string | number>) => string
