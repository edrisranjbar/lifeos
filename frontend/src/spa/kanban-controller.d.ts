declare module 'virtual:lifeosScoped-kanban-controller' {
  interface Board { id: string; columns: { id: string; cards: {id: string}[] }[] }
  interface Model {
    state: {activeBoardId: string | null; allProjects: boolean; cardModal: {boardId?: string; cardId?: string}};
    loadState(): void;
    setupEventListeners(): void;
    render(): void;
    getBoard(id: string): Board | undefined;
    openCardModal(context: {boardId: string; columnId: string; cardId: string}): void;
    checkCardReminders(): void;
    showToast(message: string, type?: string): void;
  }
  export function createKanbanModel(ctx: {document: object; window: object; appStorage: object; setTimeout(fn: () => void, ms: number): number}): Model
}
