export const LOCALES = ["ru", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "ru";

const ru = {
  "common.cancel": "Отмена",
  "common.delete": "Удалить",
  "common.loading": "Загрузка...",

  "header.toggleTheme.toLight": "Включить светлую тему",
  "header.toggleTheme.toDark": "Включить тёмную тему",
  "header.toggleLanguage": "Сменить язык",

  "sidebar.openSidebar": "Открыть боковую панель",
  "sidebar.newChat": "Новый чат",
  "sidebar.newChatTooltip": "Новый чат",
  "sidebar.deleteAll": "Удалить все",
  "sidebar.deleteAllTooltip": "Удалить все чаты",
  "sidebar.deleteAllTitle": "Удалить все чаты?",
  "sidebar.deleteAllDescription":
    "Это действие нельзя отменить. Все ваши чаты будут безвозвратно удалены с наших серверов.",
  "sidebar.deleteAllConfirm": "Удалить все",
  "sidebar.deleteAllSuccess": "Все чаты удалены",
  "sidebar.chatbot": "Чатбот",

  "userNav.guest": "Гость",
  "userNav.settings": "Настройки",
  "userNav.login": "Войти в аккаунт",
  "userNav.signOut": "Выйти",
  "userNav.authCheckError":
    "Проверяем статус аутентификации, попробуйте ещё раз!",

  "greeting.title": "Чем я могу помочь?",
  "greeting.subtitle": "Задайте вопрос, напишите код или изучите идеи.",

  "input.placeholder": "Спросите что-нибудь...",
  "input.editPlaceholder": "Отредактируйте сообщение...",
  "input.editing": "Редактирование сообщения",
  "input.waitForModel": "Подождите, пока модель завершит ответ!",
  "input.uploadFailed": "Не удалось загрузить файл, попробуйте ещё раз!",
  "input.uploadFilesFailed": "Не удалось загрузить файлы",
  "input.pastedImagesFailed": "Не удалось загрузить вставленные изображения",
  "input.attachFile": "Прикрепить файл",
  "input.importStitch": "Импорт из Stitch",

  "slash.renameHint": "Переименование доступно из меню чата в боковой панели.",
  "slash.deleteChatPrompt": "Удалить этот чат?",
  "slash.chatDeleted": "Чат удалён",
  "slash.deleteAllPrompt": "Удалить все чаты?",

  "visibility.private": "Приватный",
  "visibility.private.description": "Только вы имеете доступ к этому чату",
  "visibility.public": "Публичный",
  "visibility.public.description":
    "Любой, у кого есть ссылка, может открыть этот чат",

  "suggestion.1": "В чём преимущества использования Next.js?",
  "suggestion.2": "Напиши код алгоритма Дейкстры",
  "suggestion.3": "Помоги написать эссе о Кремниевой долине",
  "suggestion.4": "Какая погода в Сан-Франциско?",
} as const;

type TranslationKey = keyof typeof ru;

const en: Record<TranslationKey, string> = {
  "common.cancel": "Cancel",
  "common.delete": "Delete",
  "common.loading": "Loading...",

  "header.toggleTheme.toLight": "Switch to light theme",
  "header.toggleTheme.toDark": "Switch to dark theme",
  "header.toggleLanguage": "Switch language",

  "sidebar.openSidebar": "Open sidebar",
  "sidebar.newChat": "New chat",
  "sidebar.newChatTooltip": "New Chat",
  "sidebar.deleteAll": "Delete all",
  "sidebar.deleteAllTooltip": "Delete All Chats",
  "sidebar.deleteAllTitle": "Delete all chats?",
  "sidebar.deleteAllDescription":
    "This action cannot be undone. This will permanently delete all your chats and remove them from our servers.",
  "sidebar.deleteAllConfirm": "Delete All",
  "sidebar.deleteAllSuccess": "All chats deleted",
  "sidebar.chatbot": "Chatbot",

  "userNav.guest": "Guest",
  "userNav.settings": "Settings",
  "userNav.login": "Login to your account",
  "userNav.signOut": "Sign out",
  "userNav.authCheckError":
    "Checking authentication status, please try again!",

  "greeting.title": "What can I help with?",
  "greeting.subtitle": "Ask a question, write code, or explore ideas.",

  "input.placeholder": "Ask anything...",
  "input.editPlaceholder": "Edit your message...",
  "input.editing": "Editing message",
  "input.waitForModel": "Please wait for the model to finish its response!",
  "input.uploadFailed": "Failed to upload file, please try again!",
  "input.uploadFilesFailed": "Failed to upload files",
  "input.pastedImagesFailed": "Failed to upload pasted image(s)",
  "input.attachFile": "Attach file",
  "input.importStitch": "Import from Stitch",

  "slash.renameHint": "Rename is available from the sidebar chat menu.",
  "slash.deleteChatPrompt": "Delete this chat?",
  "slash.chatDeleted": "Chat deleted",
  "slash.deleteAllPrompt": "Delete all chats?",

  "visibility.private": "Private",
  "visibility.private.description": "Only you can access this chat",
  "visibility.public": "Public",
  "visibility.public.description":
    "Anyone with the link can access this chat",

  "suggestion.1": "What are the advantages of using Next.js?",
  "suggestion.2": "Write code to demonstrate Dijkstra's algorithm",
  "suggestion.3": "Help me write an essay about Silicon Valley",
  "suggestion.4": "What is the weather in San Francisco?",
};

export const translations: Record<Locale, Record<TranslationKey, string>> = {
  ru,
  en,
};

export type { TranslationKey };
