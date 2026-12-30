const state = {
  sentMessages: [],
  editedMessages: [],
  editedCaptions: [],
  deletedMessages: [],
  answeredCallbacks: [],
  clearedMarkups: [],
  photoMessages: [],
  kv: new Map(),
  cache: new Map(),
  nextMessageId: 1,
  kvUnavailable: false,
  photoError: null,
  photoResult: { photo: [] },
  deleteError: null,
  sendMessageError: null,
  supportGroupMemberCount: 2,
  supportGroupAdministrators: [],
  supportGroupOrganizerStatus: 'administrator',
  supportGroupBotStatus: 'member',
  supportGroupIsForum: false,
  createdTopics: [],
  deletedTopics: [],
  nextThreadId: 100,
  forumTopicError: null,
};

export function resetRuntimeSdk({
  kvUnavailable = false,
  photoError = null,
  photoResult = { photo: [] },
  deleteError = null,
  sendMessageError = null,
  supportGroupMemberCount = 2,
  supportGroupAdministrators = [],
  supportGroupOrganizerStatus = 'administrator',
  supportGroupBotStatus = 'member',
  supportGroupIsForum = false,
  forumTopicError = null,
} = {}) {
  state.sentMessages = [];
  state.editedMessages = [];
  state.editedCaptions = [];
  state.deletedMessages = [];
  state.answeredCallbacks = [];
  state.clearedMarkups = [];
  state.photoMessages = [];
  state.kv = new Map();
  state.cache = new Map();
  state.nextMessageId = 1;
  state.kvUnavailable = kvUnavailable;
  state.photoError = photoError;
  state.photoResult = photoResult;
  state.deleteError = deleteError;
  state.sendMessageError = sendMessageError;
  state.supportGroupMemberCount = supportGroupMemberCount;
  state.supportGroupAdministrators = supportGroupAdministrators;
  state.supportGroupOrganizerStatus = supportGroupOrganizerStatus;
  state.supportGroupBotStatus = supportGroupBotStatus;
  state.supportGroupIsForum = supportGroupIsForum;
  state.createdTopics = [];
  state.deletedTopics = [];
  state.nextThreadId = 100;
  state.forumTopicError = forumTopicError;
}

function unavailable() {
  return Object.assign(new Error('The storage engine is unavailable'), {
    name: 'KvError',
    type: 'UNAVAILABLE',
  });
}

export function runtimeSdkState() {
  return state;
}

export class InputFile {
  constructor(bytes, filename, options = {}) {
    this.bytes = bytes;
    this.filename = filename;
    this.options = options;
  }
}

export const api = {
  async sendMessage(payload) {
    if (state.sendMessageError) throw state.sendMessageError;
    state.sentMessages.push(payload);
    return { message_id: state.nextMessageId++ };
  },
  async editMessageText(payload) {
    state.editedMessages.push(payload);
    return payload;
  },
  async editMessageCaption(payload) {
    state.editedCaptions.push(payload);
    return payload;
  },
  async deleteMessage(payload) {
    if (state.deleteError) throw state.deleteError;
    state.deletedMessages.push(payload);
    return true;
  },
  async answerCallbackQuery(payload) {
    state.answeredCallbacks.push(payload);
    return true;
  },
  async editMessageReplyMarkup(payload) {
    state.clearedMarkups.push(payload);
    return true;
  },
  async getMe() {
    return { id: 999, username: 'paketping_test_bot' };
  },
  async getChat(payload) {
    return {
      id: payload.chat_id,
      type: state.supportGroupIsForum ? 'supergroup' : 'group',
      ...(state.supportGroupIsForum ? { is_forum: true } : {}),
    };
  },
  async createForumTopic(payload) {
    if (state.forumTopicError) throw state.forumTopicError;
    const messageThreadId = state.nextThreadId++;
    state.createdTopics.push({ ...payload, message_thread_id: messageThreadId });
    return { message_thread_id: messageThreadId, name: payload.name };
  },
  async deleteForumTopic(payload) {
    state.deletedTopics.push(payload);
    return true;
  },
  async getChatMemberCount() {
    return state.supportGroupMemberCount;
  },
  async getChatAdministrators() {
    return state.supportGroupAdministrators;
  },
  async getChatMember({ user_id: userId }) {
    if (userId === 999) {
      return { status: state.supportGroupBotStatus, user: { id: 999, is_bot: true } };
    }
    return { status: state.supportGroupOrganizerStatus, user: { id: userId, is_bot: false } };
  },
  async getFileContent() {
    return new Uint8Array([1, 2, 3]);
  },
  async sendPhoto(payload) {
    if (state.photoError) throw state.photoError;
    state.photoMessages.push(payload);
    return { message_id: state.nextMessageId++, ...state.photoResult };
  },
};

export const kv = {
  async get(key) {
    if (state.kvUnavailable) return null;
    return state.kv.get(key) ?? null;
  },
  async set(key, value) {
    if (state.kvUnavailable) throw unavailable();
    state.kv.set(key, value);
  },
  async delete(key) {
    if (state.kvUnavailable) return false;
    state.kv.delete(key);
    return true;
  },
  async add(key, value) {
    if (state.kvUnavailable) return false;
    if (state.kv.has(key)) return false;
    state.kv.set(key, value);
    return true;
  },
};

export const cache = {
  async incr(key) {
    const next = (state.cache.get(key) ?? 0) + 1;
    state.cache.set(key, next);
    return next;
  },
  async add(key, value) {
    if (state.cache.has(key)) return false;
    state.cache.set(key, value);
    return true;
  },
  async delete(key) {
    state.cache.delete(key);
  },
};
