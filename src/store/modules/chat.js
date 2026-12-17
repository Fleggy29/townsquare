const state = () => ({
  phase: "day",
  rooms: [],
  conversations: [],
  pendingPings: [],
  participants: [],
  currentRoomId: null,
  currentConversationId: null,
  messages: [],
  error: "",
});

const mutations = {
  setState(state, payload) {
    state.phase = payload.phase || "day";
    state.rooms = payload.rooms || [];
    state.conversations = payload.conversations || [];
    state.pendingPings = payload.pendingPings || [];
    state.participants = payload.participants || [];
    state.currentRoomId = payload.currentRoomId || null;
    state.currentConversationId = payload.currentConversationId || null;
  },
  setHistory(state, payload) {
    state.messages = payload.messages || [];
  },
  addMessage(state, payload) {
    if (!payload || !payload.message) return;
    const isCurrentContext = payload.conversationId
      ? payload.conversationId === state.currentConversationId
      : !state.currentConversationId && payload.roomId === state.currentRoomId;
    if (!isCurrentContext) return;
    if (!state.messages.some((message) => message.id === payload.message.id)) {
      state.messages.push(payload.message);
      if (state.messages.length > 100) state.messages.shift();
    }
  },
  setError(state, message) {
    state.error = message || "";
  },
  clearError(state) {
    state.error = "";
  },
};

const actions = {
  send({ commit }, { command, params }) {
    commit("clearError");
    // The socket plugin observes this action and sends the command over the
    // authenticated live-session connection.
  },
};

export default {
  namespaced: true,
  state,
  mutations,
  actions,
};
