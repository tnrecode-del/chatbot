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

  "auth.email": "Электронная почта",
  "auth.password": "Пароль",
  "auth.submitFormSr": "Отправить форму",
  "auth.loadingSr": "Загрузка",

  "auth.login.title": "С возвращением",
  "auth.login.subtitle": "Войдите в свой аккаунт, чтобы продолжить",
  "auth.login.submit": "Войти",
  "auth.login.noAccount": "Нет аккаунта? ",
  "auth.login.signUpLink": "Зарегистрироваться",
  "auth.login.invalidCredentials": "Неверные учётные данные!",
  "auth.login.invalidData": "Не удалось проверить отправленные данные!",

  "auth.register.title": "Создать аккаунт",
  "auth.register.subtitle": "Начните бесплатно",
  "auth.register.submit": "Зарегистрироваться",
  "auth.register.haveAccount": "Уже есть аккаунт? ",
  "auth.register.signInLink": "Войти",
  "auth.register.userExists": "Аккаунт уже существует!",
  "auth.register.failed": "Не удалось создать аккаунт!",
  "auth.register.success": "Аккаунт создан!",
  "auth.register.invalidData": "Не удалось проверить отправленные данные!",

  "history.title": "История",
  "history.empty": "Ваши диалоги появятся здесь, как только вы начнёте чат!",
  "history.loginToSave": "Войдите, чтобы сохранять и возвращаться к прошлым чатам!",
  "history.group.today": "Сегодня",
  "history.group.yesterday": "Вчера",
  "history.group.lastWeek": "Последние 7 дней",
  "history.group.lastMonth": "Последние 30 дней",
  "history.group.older": "Ранее",
  "history.deleteSuccess": "Чат удалён",
  "history.deleteFailed": "Не удалось удалить чат",
  "history.deletingSr": "Удаление чата",
  "history.deleteDialogTitle": "Вы точно уверены?",
  "history.deleteDialogDescription":
    "Это действие нельзя отменить. Чат будет навсегда удалён с наших серверов.",
  "history.deleteDialogContinue": "Продолжить",

  "historyItem.more": "Ещё",
  "historyItem.renameAriaLabel": "Переименовать чат",
  "historyItem.rename": "Переименовать",
  "historyItem.share": "Поделиться",
  "historyItem.delete": "Удалить",
  "historyItem.renameFailed": "Не удалось переименовать",

  "messageActions.edit": "Редактировать",
  "messageActions.copy": "Копировать",
  "messageActions.upvote": "Лайк ответу",
  "messageActions.downvote": "Дизлайк ответу",
  "messageActions.noText": "Нет текста для копирования!",
  "messageActions.copied": "Скопировано в буфер обмена!",
  "messageActions.upvoting": "Отмечаем лайк...",
  "messageActions.upvoted": "Лайк поставлен!",
  "messageActions.upvoteFailed": "Не удалось поставить лайк.",
  "messageActions.downvoting": "Отмечаем дизлайк...",
  "messageActions.downvoted": "Дизлайк поставлен!",
  "messageActions.downvoteFailed": "Не удалось поставить дизлайк.",

  "messages.scrollToBottom": "Прокрутить вниз",

  "artifact.actionFailed": "Не удалось выполнить действие",
  "artifact.openInNewTab": "Открыть в новой вкладке",
  "artifact.viewChanges": "Показать изменения",
  "artifact.viewPrevious": "Предыдущая версия",
  "artifact.viewNext": "Следующая версия",
  "artifact.copyToClipboard": "Копировать в буфер",
  "artifact.copiedImage": "Изображение скопировано в буфер!",
  "artifact.copiedCsv": "CSV скопирован в буфер!",
  "artifact.addFinalPolish": "Финальная доводка",
  "artifact.requestSuggestions": "Запросить предложения",
  "artifact.formatCleanData": "Отформатировать и очистить данные",
  "artifact.analyzeVisualize": "Проанализировать и визуализировать",
  "artifact.signInToGenerate": "Войдите, чтобы генерировать макеты экранов",
  "artifact.executeCode": "Выполнить код",
  "artifact.copyCode": "Копировать код в буфер",
  "artifact.addComments": "Добавить комментарии",
  "artifact.addLogs": "Добавить логи",
  "artifact.copyCsv": "Копировать как .csv",
  "artifact.signIn": "Войти",
  "artifact.allScreens": "Все экраны ({count})",
  "artifact.screenFallback": "Экран",
  "artifact.openTitle": "Открыть {title}",
  "artifact.openTitleInNewTab": "Открыть {title} в новой вкладке",
  "artifact.downloadTitle": "Скачать {title}",
  "artifact.downloadTitleHtml": "Скачать {title}.html",

  "settings.title": "Настройки",
  "settings.backToChat": "Назад к чату",
  "settings.integrationsTitle": "Интеграции",
  "settings.integrationsDescription":
    "Подключайте сторонние инструменты, используемые вашими дизайнами.",
  "settings.stitch.connected": "Подключено",
  "settings.stitch.notConnected": "Не подключено",
  "settings.stitch.description":
    "Генерируйте адаптивный UI-дизайн в Google Stitch и импортируйте существующие проекты прямо в чат.",
  "settings.stitch.keyHint": "Ключ оканчивается на {hint}",
  "settings.stitch.disconnect": "Отключить",
  "settings.stitch.connect": "Подключить",
  "settings.stitch.disconnectedToast": "Stitch отключён",
  "settings.stitch.disconnectFailed": "Не удалось отключить",

  "message.thinking": "Думаю...",
  "chat.genericError": "Упс, произошла ошибка!",

  "stitchImport.title": "Импорт проекта Stitch",
  "stitchImport.description":
    "Выберите проект, чтобы привязать его к этому чату. Все его экраны будут загружены группой.",
  "stitchImport.connectFirst":
    "Сначала подключите Stitch, чтобы импортировать существующие проекты.",
  "stitchImport.connectButton": "Подключить Stitch",
  "stitchImport.allLinked":
    "Все ваши проекты Stitch уже привязаны к чату.",
  "stitchImport.listAriaLabel": "Проекты Stitch",
  "stitchImport.untitled": "Без названия",
  "stitchImport.importing": "Импорт…",
  "stitchImport.import": "Импортировать",
  "stitchImport.invalidProject": "Некорректный проект",
  "stitchImport.importFailed": "Импорт не удался",

  "stitchConnect.title": "Подключить Stitch",
  "stitchConnect.descriptionPrefix":
    "Вставьте ключ API Stitch, чтобы генерировать макеты экранов. Получить ключ можно на ",
  "stitchConnect.descriptionSuffix": " → Settings → API Keys.",
  "stitchConnect.submit": "Проверить и подключить",
  "stitchConnect.submitting": "Подключаем...",
  "stitchConnect.connectedToast": "Stitch подключён",
  "stitchConnect.failed": "Не удалось подключить Stitch",
  "stitchConnect.networkError": "Сетевая ошибка",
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

  "auth.email": "Email",
  "auth.password": "Password",
  "auth.submitFormSr": "Submit form",
  "auth.loadingSr": "Loading",

  "auth.login.title": "Welcome back",
  "auth.login.subtitle": "Sign in to your account to continue",
  "auth.login.submit": "Sign in",
  "auth.login.noAccount": "No account? ",
  "auth.login.signUpLink": "Sign up",
  "auth.login.invalidCredentials": "Invalid credentials!",
  "auth.login.invalidData": "Failed validating your submission!",

  "auth.register.title": "Create account",
  "auth.register.subtitle": "Get started for free",
  "auth.register.submit": "Sign up",
  "auth.register.haveAccount": "Have an account? ",
  "auth.register.signInLink": "Sign in",
  "auth.register.userExists": "Account already exists!",
  "auth.register.failed": "Failed to create account!",
  "auth.register.success": "Account created!",
  "auth.register.invalidData": "Failed validating your submission!",

  "history.title": "History",
  "history.empty": "Your conversations will appear here once you start chatting!",
  "history.loginToSave": "Login to save and revisit previous chats!",
  "history.group.today": "Today",
  "history.group.yesterday": "Yesterday",
  "history.group.lastWeek": "Last 7 days",
  "history.group.lastMonth": "Last 30 days",
  "history.group.older": "Older",
  "history.deleteSuccess": "Chat deleted",
  "history.deleteFailed": "Failed to delete chat",
  "history.deletingSr": "Deleting chat",
  "history.deleteDialogTitle": "Are you absolutely sure?",
  "history.deleteDialogDescription":
    "This action cannot be undone. This will permanently delete your chat and remove it from our servers.",
  "history.deleteDialogContinue": "Continue",

  "historyItem.more": "More",
  "historyItem.renameAriaLabel": "Rename chat",
  "historyItem.rename": "Rename",
  "historyItem.share": "Share",
  "historyItem.delete": "Delete",
  "historyItem.renameFailed": "Rename failed",

  "messageActions.edit": "Edit",
  "messageActions.copy": "Copy",
  "messageActions.upvote": "Upvote Response",
  "messageActions.downvote": "Downvote Response",
  "messageActions.noText": "There's no text to copy!",
  "messageActions.copied": "Copied to clipboard!",
  "messageActions.upvoting": "Upvoting Response...",
  "messageActions.upvoted": "Upvoted Response!",
  "messageActions.upvoteFailed": "Failed to upvote response.",
  "messageActions.downvoting": "Downvoting Response...",
  "messageActions.downvoted": "Downvoted Response!",
  "messageActions.downvoteFailed": "Failed to downvote response.",

  "messages.scrollToBottom": "Scroll to bottom",

  "artifact.actionFailed": "Failed to execute action",
  "artifact.openInNewTab": "Open in new tab",
  "artifact.viewChanges": "View changes",
  "artifact.viewPrevious": "View Previous version",
  "artifact.viewNext": "View Next version",
  "artifact.copyToClipboard": "Copy to clipboard",
  "artifact.copiedImage": "Copied image to clipboard!",
  "artifact.copiedCsv": "Copied csv to clipboard!",
  "artifact.addFinalPolish": "Add final polish",
  "artifact.requestSuggestions": "Request suggestions",
  "artifact.formatCleanData": "Format and clean data",
  "artifact.analyzeVisualize": "Analyze and visualize data",
  "artifact.signInToGenerate": "Sign in to generate design screens",
  "artifact.executeCode": "Execute code",
  "artifact.copyCode": "Copy code to clipboard",
  "artifact.addComments": "Add comments",
  "artifact.addLogs": "Add logs",
  "artifact.copyCsv": "Copy as .csv",
  "artifact.signIn": "Sign in",
  "artifact.allScreens": "All screens ({count})",
  "artifact.screenFallback": "Screen",
  "artifact.openTitle": "Open {title}",
  "artifact.openTitleInNewTab": "Open {title} in new tab",
  "artifact.downloadTitle": "Download {title}",
  "artifact.downloadTitleHtml": "Download {title}.html",

  "settings.title": "Settings",
  "settings.backToChat": "Back to chat",
  "settings.integrationsTitle": "Integrations",
  "settings.integrationsDescription":
    "Connect third-party tools used by your designs.",
  "settings.stitch.connected": "Connected",
  "settings.stitch.notConnected": "Not connected",
  "settings.stitch.description":
    "Generate responsive UI designs with Google Stitch and import existing projects directly into your chats.",
  "settings.stitch.keyHint": "Key ending in {hint}",
  "settings.stitch.disconnect": "Disconnect",
  "settings.stitch.connect": "Connect",
  "settings.stitch.disconnectedToast": "Disconnected Stitch",
  "settings.stitch.disconnectFailed": "Disconnect failed",

  "message.thinking": "Thinking...",
  "chat.genericError": "Oops, an error occurred!",

  "stitchImport.title": "Import Stitch project",
  "stitchImport.description":
    "Pick a project to link to this chat. All of its screens will be loaded as a group.",
  "stitchImport.connectFirst":
    "Connect Stitch first to import existing projects.",
  "stitchImport.connectButton": "Connect Stitch",
  "stitchImport.allLinked":
    "All your Stitch projects are already linked to a chat.",
  "stitchImport.listAriaLabel": "Stitch projects",
  "stitchImport.untitled": "Untitled project",
  "stitchImport.importing": "Importing…",
  "stitchImport.import": "Import",
  "stitchImport.invalidProject": "Invalid project",
  "stitchImport.importFailed": "Import failed",

  "stitchConnect.title": "Connect Stitch",
  "stitchConnect.descriptionPrefix":
    "Paste your Stitch API key to generate design screens. Get a key from ",
  "stitchConnect.descriptionSuffix": " → Settings → API Keys.",
  "stitchConnect.submit": "Test & Connect",
  "stitchConnect.submitting": "Connecting...",
  "stitchConnect.connectedToast": "Stitch connected",
  "stitchConnect.failed": "Failed to connect Stitch",
  "stitchConnect.networkError": "Network error",
};

export const translations: Record<Locale, Record<TranslationKey, string>> = {
  ru,
  en,
};

export type { TranslationKey };
