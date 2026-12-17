<template>
  <div class="chat-widget" :class="{ expanded: isOpen }">
    <button class="chat-toggle" @click="isOpen = !isOpen">
      {{ isOpen ? "Close chat" : "Open chat" }}
      <span v-if="!isOpen && chat.pendingPings.length" class="chat-count">
        {{ chat.pendingPings.length }}
      </span>
    </button>

    <section v-if="isOpen" class="chat-panel">
      <header class="chat-header">
        <div>
          <strong>Town Square Chat</strong>
          <small>{{ chat.phase === "night" ? "Night · private requests only" : "Day · text chat" }}</small>
        </div>
        <span class="chat-mode">Text</span>
      </header>

      <p v-if="chat.error" class="chat-error">{{ chat.error }}</p>

      <section v-if="chat.pendingPings.length" class="chat-requests">
        <strong>Private conversation request</strong>
        <div v-for="ping in chat.pendingPings" :key="ping.id" class="chat-request">
          <span>{{ participantName(ping.senderId) }} wants to talk.</span>
          <button @click="respond(ping.id, true)">Accept</button>
          <button class="secondary" @click="respond(ping.id, false)">Decline</button>
        </div>
      </section>

      <div class="chat-layout">
        <aside class="chat-sidebar">
          <strong>Rooms</strong>
          <button
            v-for="room in chat.rooms"
            :key="room.id"
            :class="{ selected: !chat.currentConversationId && chat.currentRoomId === room.id }"
            :disabled="chat.phase === 'night' || session.isSpectator"
            @click="joinRoom(room.id)"
          >{{ room.name }}</button>

          <div v-if="session.isSpectator && chat.phase === 'day'" class="chat-create-room">
            <input v-model="roomName" maxlength="40" placeholder="New room name">
            <button @click="createRoom">Create room</button>
          </div>

          <strong v-if="chat.conversations.length">Private chats</strong>
          <div v-for="conversation in chat.conversations" :key="conversation.id" class="chat-conversation">
            <button
              :class="{ selected: chat.currentConversationId === conversation.id }"
              @click="selectConversation(conversation.id)"
            >{{ conversation.kind === "night-private" ? "Night conversation" : "Private conversation" }}</button>
            <button
              v-if="session.isSpectator"
              class="secondary"
              @click="storytellerJoin(conversation.id)"
            >Join</button>
          </div>

          <div v-if="chat.phase === 'day' || session.isSpectator" class="chat-ping">
            <strong>{{ session.isSpectator ? "Contact a player" : "Invite a player" }}</strong>
            <select v-model="recipientId">
              <option value="">Choose player…</option>
              <option
                v-for="person in pingableParticipants"
                :key="person.id"
                :value="person.id"
              >{{ participantName(person.id) }}</option>
            </select>
            <button :disabled="!recipientId" @click="ping">Request private chat</button>
          </div>
        </aside>

        <main class="chat-main">
          <div class="chat-context">
            <strong>{{ chat.currentConversationId ? "Private conversation" : currentRoomName }}</strong>
            <button
              v-if="chat.currentConversationId"
              class="secondary"
              @click="endConversation"
            >Leave chat</button>
          </div>
          <div ref="messageList" class="chat-messages">
            <p v-if="!chat.messages.length" class="chat-empty">No messages yet.</p>
            <div v-for="message in chat.messages" :key="message.id" class="chat-message">
              <strong>{{ message.senderName }}</strong>
              <span>{{ message.text }}</span>
              <small>{{ formatTime(message.timestamp) }}</small>
            </div>
          </div>
          <form class="chat-compose" @submit.prevent="sendMessage">
            <input v-model="messageText" maxlength="1000" placeholder="Write a message…" :disabled="!canSend">
            <button type="submit" :disabled="!canSend || !messageText.trim()">Send</button>
          </form>
        </main>
      </div>
    </section>
  </div>
</template>

<script>
import { mapState } from "vuex";

export default {
  name: "ChatPanel",
  data() {
    return {
      isOpen: false,
      messageText: "",
      recipientId: "",
      roomName: "",
    };
  },
  computed: {
    ...mapState(["session"]),
    ...mapState("players", ["players"]),
    chat() {
      return this.$store.state.chat;
    },
    canSend() {
      return !!this.chat.currentConversationId ||
        (this.chat.phase === "day" && !!this.chat.currentRoomId);
    },
    pingableParticipants() {
      return this.chat.participants.filter((person) =>
        !person.isStoryteller && person.id !== this.session.playerId
      );
    },
    currentRoomName() {
      const room = this.chat.rooms.find((item) => item.id === this.chat.currentRoomId);
      return room ? room.name : "Town Square";
    },
  },
  watch: {
    "chat.currentConversationId": "loadHistory",
    "chat.currentRoomId": "loadHistory",
    "chat.phase": "loadHistory",
    "chat.messages": {
      handler() {
        this.$nextTick(() => {
          const list = this.$refs.messageList;
          if (list) list.scrollTop = list.scrollHeight;
        });
      },
      deep: true,
    },
  },
  mounted() {
    this.send("chat:getState");
  },
  methods: {
    send(command, params) {
      this.$store.dispatch("chat/send", { command, params: params || {} });
    },
    loadHistory() {
      if (this.chat.currentConversationId) {
        this.send("chat:getHistory", { conversationId: this.chat.currentConversationId });
      } else if (this.chat.currentRoomId && this.chat.phase === "day") {
        this.send("chat:getHistory", {});
      } else {
        this.$store.commit("chat/setHistory", { messages: [] });
      }
    },
    participantName(id) {
      if (id === "host") return "Storyteller";
      const seat = this.players.find((player) => player.id === id);
      return seat && seat.name ? seat.name : "Player " + String(id).slice(-4);
    },
    respond(pingId, accepted) {
      this.send("chat:respond", { pingId, accepted });
      this.isOpen = true;
    },
    joinRoom(roomId) {
      this.send("chat:joinRoom", { roomId });
    },
    createRoom() {
      const name = this.roomName.trim();
      if (!name) return;
      this.send("chat:createRoom", { name });
      this.roomName = "";
    },
    ping() {
      if (!this.recipientId) return;
      this.send("chat:ping", { recipientId: this.recipientId });
      this.recipientId = "";
    },
    storytellerJoin(conversationId) {
      this.send("chat:storytellerJoin", { conversationId });
    },
    selectConversation(conversationId) {
      this.$store.commit("chat/setHistory", { messages: [] });
      this.$store.commit("chat/setState", Object.assign({}, this.chat, {
        currentConversationId: conversationId,
        currentRoomId: null,
      }));
      this.send("chat:getHistory", { conversationId });
    },
    endConversation() {
      this.send("chat:endConversation", { conversationId: this.chat.currentConversationId });
    },
    sendMessage() {
      const text = this.messageText.trim();
      if (!text || !this.canSend) return;
      this.send("chat:message", {
        conversationId: this.chat.currentConversationId || undefined,
        text,
      });
      this.messageText = "";
    },
    formatTime(timestamp) {
      return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    },
  },
};
</script>

<style scoped>
.chat-widget {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 1000;
  font-family: Arial, sans-serif;
  color: #f4f0e8;
}
.chat-toggle, .chat-panel button {
  border: 1px solid #a88a55;
  border-radius: 5px;
  background: #342b22;
  color: #fff8e8;
  padding: 8px 11px;
  cursor: pointer;
}
.chat-toggle { box-shadow: 0 3px 12px #0008; }
.chat-count {
  display: inline-block;
  margin-left: 6px;
  min-width: 18px;
  border-radius: 10px;
  background: #9e342b;
}
.chat-panel {
  width: min(680px, calc(100vw - 28px));
  height: min(520px, calc(100vh - 90px));
  margin-bottom: 8px;
  display: flex;
  flex-direction: column;
  background: #211d1a;
  border: 1px solid #8c7047;
  border-radius: 8px;
  box-shadow: 0 8px 30px #000b;
  overflow: hidden;
}
.chat-header, .chat-context {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  background: #332a22;
}
.chat-header small { display: block; margin-top: 3px; color: #c8bda9; }
.chat-mode { color: #d8c49f; text-transform: uppercase; font-size: 11px; }
.chat-error { margin: 0; padding: 7px 12px; color: #ffb5a9; background: #51251f; }
.chat-requests { padding: 9px 12px; background: #42321f; }
.chat-request { display: flex; gap: 7px; align-items: center; flex-wrap: wrap; margin-top: 6px; }
.chat-request span { flex: 1; }
.chat-layout { display: flex; flex: 1; min-height: 0; }
.chat-sidebar {
  width: 190px;
  flex: 0 0 190px;
  overflow-y: auto;
  padding: 10px;
  border-right: 1px solid #514536;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.chat-sidebar > strong { margin-top: 5px; color: #d8c49f; }
.chat-sidebar button { text-align: left; }
.chat-sidebar button:disabled { opacity: .45; cursor: default; }
.chat-sidebar button.selected { background: #725a38; }
.chat-sidebar button.secondary, .chat-request button.secondary, .chat-context button.secondary {
  background: #4b4741;
  border-color: #777;
}
.chat-create-room, .chat-ping { display: flex; flex-direction: column; gap: 6px; }
.chat-sidebar input, .chat-sidebar select, .chat-compose input {
  min-width: 0;
  padding: 8px;
  border: 1px solid #71634f;
  border-radius: 4px;
  background: #171513;
  color: #fff;
}
.chat-conversation { display: flex; flex-direction: column; gap: 4px; }
.chat-main { display: flex; flex: 1; min-width: 0; flex-direction: column; }
.chat-context { gap: 8px; border-bottom: 1px solid #514536; }
.chat-messages { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px; }
.chat-message { display: grid; grid-template-columns: auto 1fr auto; gap: 8px; margin-bottom: 9px; align-items: baseline; }
.chat-message strong { color: #d8c49f; }
.chat-message small { color: #a99d8c; font-size: 10px; }
.chat-empty { color: #a99d8c; text-align: center; margin-top: 35px; }
.chat-compose { display: flex; gap: 7px; padding: 9px; border-top: 1px solid #514536; }
.chat-compose input { flex: 1; }
@media (max-width: 560px) {
  .chat-panel { height: min(600px, calc(100vh - 80px)); }
  .chat-sidebar { width: 130px; flex-basis: 130px; padding: 7px; }
  .chat-message { grid-template-columns: 1fr auto; }
  .chat-message span { grid-column: 1 / -1; grid-row: 2; }
}
</style>
