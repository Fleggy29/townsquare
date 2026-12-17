"use strict";

const VoiceManager = require("./voiceManager");

const MAX_MESSAGE_LENGTH = 1000;

/**
 * Bridges the existing authenticated Town Square WebSocket connections to
 * the server-authoritative conversation manager. Identity always comes from
 * ws.playerId; clients cannot nominate a sender ID.
 *
 * Messages are deliberately in-memory for this first integration slice.
 */
class ChatSocketAdapter {
  constructor() {
    this.voice = new VoiceManager();
    this.messages = new Map();
  }

  _send(ws, command, params) {
    if (ws.readyState === 1) ws.send(JSON.stringify([command, params]));
  }

  _clients(channel, channels) {
    return (channels[channel] || []).filter(
      (client) => client.readyState === 1 &&
        (client.playerId === "host" || client.playerId.indexOf("__s_") === 0),
    );
  }

  _sendState(ws) {
    try {
      this._send(ws, "chat:state", this.voice.getState(ws.channel, ws.playerId));
    } catch (error) {
      // A socket may connect before the Storyteller has created the session.
    }
  }

  _refresh(channel, channels) {
    this._clients(channel, channels).forEach((client) => this._sendState(client));
  }

  connect(ws, channels) {
    try {
      if (ws.playerId === "host") {
        if (!this.voice.sessions.has(ws.channel)) {
          this.voice.createSession(ws.channel, "host");
        }
        // A player can arrive before the Storyteller. Register any already
        // connected sockets now that the session exists.
        const session = this.voice._session(ws.channel);
        (channels[ws.channel] || []).forEach((client) => {
          if (client.playerId !== "host" && !session.participants.has(client.playerId)) {
            this.voice.addParticipant(ws.channel, client.playerId, { displayName: "Player" });
          }
        });
      } else if (this.voice.sessions.has(ws.channel)) {
        const session = this.voice._session(ws.channel);
        if (!session.participants.has(ws.playerId)) {
          this.voice.addParticipant(ws.channel, ws.playerId, {
            displayName: "Player",
          });
        }
      }
      if (channels) this._refresh(ws.channel, channels);
      else this._sendState(ws);
    } catch (error) {
      this._send(ws, "chat:error", { message: error.message });
    }
  }

  disconnect(ws, channels) {
    if (!this.voice.sessions.has(ws.channel)) return;
    try {
      const session = this.voice._session(ws.channel);
      if (session.participants.has(ws.playerId)) {
        this.voice.removeParticipant(ws.channel, ws.playerId);
      }
      if (this.voice.sessions.has(ws.channel)) {
        this._refresh(ws.channel, channels);
      }
    } catch (error) {
      // Disconnect cleanup must not interfere with the existing game socket.
    }
  }

  syncPhase(ws, isNight, channels) {
    if (ws.playerId !== "host" || !this.voice.sessions.has(ws.channel)) return;
    try {
      this.voice.setPhase(ws.channel, "host", isNight ? "night" : "day");
      this._refresh(ws.channel, channels);
    } catch (error) {
      this._send(ws, "chat:error", { message: error.message });
    }
  }

  handle(ws, command, params, channels) {
    if (!command || command.indexOf("chat:") !== 0) return false;
    if (!this.voice.sessions.has(ws.channel)) {
      this._send(ws, "chat:error", { message: "Chat is not ready until the Storyteller is connected." });
      return true;
    }

    const actorId = ws.playerId;
    try {
      switch (command) {
        case "chat:getState":
          this._sendState(ws);
          break;
        case "chat:createRoom":
          if (actorId !== "host") throw new Error("Only the Storyteller can create rooms");
          this.voice.createOpenRoom(ws.channel, actorId, params && params.name);
          this._refresh(ws.channel, channels);
          break;
        case "chat:joinRoom":
          this.voice.joinOpenRoom(ws.channel, actorId, params && params.roomId);
          this._refresh(ws.channel, channels);
          break;
        case "chat:ping":
          this.voice.requestConversation(ws.channel, actorId, params && params.recipientId);
          this._refresh(ws.channel, channels);
          break;
        case "chat:respond":
          this.voice.respondToPing(
            ws.channel, actorId, params && params.pingId, !!(params && params.accepted),
          );
          this._refresh(ws.channel, channels);
          break;
        case "chat:storytellerJoin":
          if (actorId !== "host") throw new Error("Only the Storyteller can join directly");
          this.voice.storytellerJoinConversation(ws.channel, actorId, params && params.conversationId);
          this._refresh(ws.channel, channels);
          break;
        case "chat:endConversation":
          this.voice.endConversation(ws.channel, actorId, params && params.conversationId);
          this._refresh(ws.channel, channels);
          break;
        case "chat:message":
          this._sendMessage(ws, params, channels);
          break;
        case "chat:getHistory":
          this._sendHistory(ws, params);
          break;
        default:
          throw new Error("Unknown chat command");
      }
    } catch (error) {
      this._send(ws, "chat:error", { message: error.message });
    }
    return true;
  }

  _sendHistory(ws, params) {
    const conversationId = params && params.conversationId;
    const session = this.voice._session(ws.channel);
    if (session.phase === "night" && !conversationId) {
      throw new Error("Open text chat is disabled at night");
    }
    // This call validates that the requester belongs to the requested room/conversation.
    this.voice.getMessageRecipients(ws.channel, ws.playerId, conversationId || null);
    const actor = this.voice._player(session, ws.playerId);
    const key = conversationId || actor.roomId;
    const channelMessages = this.messages.get(ws.channel);
    const history = channelMessages && channelMessages.get(key) || [];
    this._send(ws, "chat:history", {
      conversationId: conversationId || null,
      roomId: conversationId ? null : actor.roomId,
      messages: history.slice(),
    });
  }

  _sendMessage(ws, params, channels) {
    const text = params && typeof params.text === "string" ? params.text.trim() : "";
    const conversationId = params && params.conversationId;
    if (!text || text.length > MAX_MESSAGE_LENGTH) {
      throw new Error("Messages must contain 1–1000 characters");
    }
    const session = this.voice._session(ws.channel);
    if (session.phase === "night" && !conversationId) {
      throw new Error("Open text chat is disabled at night");
    }
    const recipientIds = this.voice.getMessageRecipients(
      ws.channel, ws.playerId, conversationId || null,
    );
    const actor = this.voice._player(session, ws.playerId);
    const message = {
      id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
      senderName: actor.isStoryteller ? "Storyteller" : actor.displayName,
      text,
      timestamp: Date.now(),
    };
    const key = conversationId || actor.roomId;
    if (!this.messages.has(ws.channel)) this.messages.set(ws.channel, new Map());
    const channelMessages = this.messages.get(ws.channel);
    if (!channelMessages.has(key)) channelMessages.set(key, []);
    const history = channelMessages.get(key);
    history.push(message);
    if (history.length > 100) history.shift();

    const clients = this._clients(ws.channel, channels);
    clients.forEach((client) => {
      if (client === ws || recipientIds.includes(client.playerId)) {
        this._send(client, "chat:message", {
          conversationId: conversationId || null,
          roomId: conversationId ? null : actor.roomId,
          message,
        });
      }
    });
  }
}

module.exports = ChatSocketAdapter;
