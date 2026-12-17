"use strict";

/**
 * Server-authoritative room and conversation rules for Grimoire.
 * Audio transport (LiveKit) and WebSocket delivery are separate adapters.
 */
class VoiceManager {
  constructor() {
    this.sessions = new Map();
    this.sequence = 0;
  }

  _id(prefix) { return prefix + "-" + (++this.sequence); }
  _session(id) {
    const value = this.sessions.get(id);
    if (!value) throw new Error("Unknown voice session");
    return value;
  }
  _player(session, id) {
    const value = session.participants.get(id);
    if (!value) throw new Error("Participant is not in this session");
    return value;
  }
  _activeConversation(session, player) {
    const value = session.conversations.get(player.conversationId);
    return value && value.status === "active" ? value : null;
  }
  _removeFromConversation(session, player) {
    const current = this._activeConversation(session, player);
    player.conversationId = null;
    if (!current) return;
    current.participantIds = current.participantIds.filter((id) => id !== player.id);
    if (current.participantIds.length < 2) {
      current.status = "ended";
      current.endedAt = Date.now();
      current.participantIds.forEach((id) => {
        const remaining = session.participants.get(id);
        if (remaining) remaining.conversationId = null;
      });
      current.participantIds = [];
    }
  }
  _createConversation(session, ids, kind) {
    const conversation = {
      id: this._id("conversation"),
      kind,
      status: "active",
      participantIds: ids.slice(),
      createdAt: Date.now(),
      endedAt: null,
    };
    session.conversations.set(conversation.id, conversation);
    ids.forEach((id) => {
      const player = this._player(session, id);
      player.conversationId = conversation.id;
      if (session.phase === "day" && !player.isStoryteller) {
        session.rooms.forEach((room) => {
          room.participantIds = room.participantIds.filter((member) => member !== id);
        });
        player.roomId = null;
      }
    });
    return conversation;
  }

  createSession(sessionId, storytellerId) {
    if (!sessionId || !storytellerId) throw new Error("Session and Storyteller IDs are required");
    if (this.sessions.has(sessionId)) throw new Error("Voice session already exists");
    const session = {
      id: sessionId,
      phase: "day",
      participants: new Map(),
      rooms: new Map(),
      conversations: new Map(),
      pings: new Map(),
    };
    session.rooms.set("town-square", {
      id: "town-square", name: "Town Square", kind: "open", participantIds: [],
    });
    this.sessions.set(sessionId, session);
    this.addParticipant(sessionId, storytellerId, {
      isStoryteller: true, displayName: "Storyteller",
    });
    return this.getState(sessionId, storytellerId);
  }

  addParticipant(sessionId, participantId, options) {
    const session = this._session(sessionId);
    if (!participantId || session.participants.has(participantId)) {
      throw new Error("Participant is invalid or already connected");
    }
    const settings = options || {};
    const player = {
      id: participantId,
      displayName: settings.displayName || "Player",
      isStoryteller: settings.isStoryteller === true,
      roomId: "town-square",
      conversationId: null,
    };
    session.participants.set(participantId, player);
    session.rooms.get("town-square").participantIds.push(participantId);
    return player;
  }

  removeParticipant(sessionId, participantId) {
    const session = this._session(sessionId);
    const player = this._player(session, participantId);
    this._removeFromConversation(session, player);
    session.rooms.forEach((room) => {
      room.participantIds = room.participantIds.filter((id) => id !== participantId);
    });
    session.pings.forEach((ping, id) => {
      if (ping.senderId === participantId || ping.recipientId === participantId) {
        session.pings.delete(id);
      }
    });
    session.participants.delete(participantId);
    if (player.isStoryteller) this.sessions.delete(sessionId);
  }

  createOpenRoom(sessionId, actorId, name) {
    const session = this._session(sessionId);
    if (!this._player(session, actorId).isStoryteller) {
      throw new Error("Only the Storyteller can create rooms");
    }
    if (session.phase !== "day") throw new Error("Open rooms are unavailable at night");
    const id = this._id("room");
    session.rooms.set(id, {
      id, name: name || "Discussion Room", kind: "open", participantIds: [],
    });
    return id;
  }

  joinOpenRoom(sessionId, participantId, roomId) {
    const session = this._session(sessionId);
    const player = this._player(session, participantId);
    if (session.phase !== "day") throw new Error("Players cannot change rooms at night");
    if (player.isStoryteller) throw new Error("Storyteller room movement is managed separately");
    const room = session.rooms.get(roomId);
    if (!room || room.kind !== "open") throw new Error("Room is not available");
    this._removeFromConversation(session, player);
    session.rooms.forEach((candidate) => {
      candidate.participantIds = candidate.participantIds.filter((id) => id !== participantId);
    });
    player.roomId = roomId;
    room.participantIds.push(participantId);
    return this.getState(sessionId, participantId);
  }

  requestConversation(sessionId, senderId, recipientId) {
    const session = this._session(sessionId);
    const sender = this._player(session, senderId);
    const recipient = this._player(session, recipientId);
    if (senderId === recipientId) throw new Error("Cannot ping yourself");
    if (session.pings.size >= 100) throw new Error("Too many pending requests");
    if (session.phase === "night") {
      if (!sender.isStoryteller || recipient.isStoryteller) {
        throw new Error("Only the Storyteller can initiate private conversations at night");
      }
    } else if (sender.isStoryteller || recipient.isStoryteller) {
      throw new Error("The Storyteller can join private conversations directly");
    }
    const ping = {
      id: this._id("ping"), senderId, recipientId, phase: session.phase,
      status: "pending", createdAt: Date.now(),
    };
    session.pings.set(ping.id, ping);
    return Object.assign({}, ping);
  }

  respondToPing(sessionId, recipientId, pingId, accepted) {
    const session = this._session(sessionId);
    const recipient = this._player(session, recipientId);
    const ping = session.pings.get(pingId);
    if (!ping || ping.recipientId !== recipientId || ping.status !== "pending") {
      throw new Error("Ping is no longer available");
    }
    if (ping.phase !== session.phase) {
      session.pings.delete(pingId);
      throw new Error("Game phase changed before the request was answered");
    }
    session.pings.delete(pingId);
    ping.status = accepted ? "accepted" : "declined";
    if (!accepted) return { ping: Object.assign({}, ping), conversation: null };

    const sender = this._player(session, ping.senderId);
    let conversation;
    if (session.phase === "night") {
      // Keep both players in Town Square; the audio adapter creates a private overlay.
      conversation = this._createConversation(session, [sender.id, recipient.id], "night-private");
      sender.roomId = "town-square";
      recipient.roomId = "town-square";
    } else {
      const recipientConversation = this._activeConversation(session, recipient);
      if (recipientConversation) {
        if (!recipientConversation.participantIds.includes(sender.id)) {
          this._removeFromConversation(session, sender);
          recipientConversation.participantIds.push(sender.id);
          sender.conversationId = recipientConversation.id;
          sender.roomId = null;
        }
        conversation = recipientConversation;
      } else {
        this._removeFromConversation(session, sender);
        conversation = this._createConversation(session, [sender.id, recipient.id], "day-private");
      }
    }
    return {
      ping: Object.assign({}, ping),
      conversation: Object.assign({}, conversation, {
        participantIds: conversation.participantIds.slice(),
      }),
    };
  }

  storytellerJoinConversation(sessionId, storytellerId, conversationId) {
    const session = this._session(sessionId);
    if (!this._player(session, storytellerId).isStoryteller) {
      throw new Error("Only the Storyteller can join directly");
    }
    const conversation = session.conversations.get(conversationId);
    if (!conversation || conversation.status !== "active") throw new Error("Conversation is not active");
    if (!conversation.participantIds.includes(storytellerId)) {
      conversation.participantIds.push(storytellerId);
    }
    this._player(session, storytellerId).conversationId = conversationId;
    return Object.assign({}, conversation, { participantIds: conversation.participantIds.slice() });
  }

  endConversation(sessionId, actorId, conversationId) {
    const session = this._session(sessionId);
    const actor = this._player(session, actorId);
    const conversation = session.conversations.get(conversationId);
    if (!conversation || conversation.status !== "active") throw new Error("Conversation is not active");
    if (!actor.isStoryteller && !conversation.participantIds.includes(actorId)) {
      throw new Error("You are not part of this conversation");
    }
    conversation.status = "ended";
    conversation.endedAt = Date.now();
    conversation.participantIds.forEach((id) => {
      const player = session.participants.get(id);
      if (!player) return;
      player.conversationId = null;
      if (!player.isStoryteller) {
        player.roomId = "town-square";
        if (session.phase === "day") session.rooms.get("town-square").participantIds.push(id);
      }
    });
    conversation.participantIds = [];
    return true;
  }

  setPhase(sessionId, actorId, phase) {
    const session = this._session(sessionId);
    if (!this._player(session, actorId).isStoryteller) {
      throw new Error("Only the Storyteller can change phase");
    }
    if (phase !== "day" && phase !== "night") throw new Error("Invalid game phase");
    if (session.phase === phase) return;
    session.phase = phase;
    session.pings.clear();
    session.conversations.forEach((conversation) => {
      if (conversation.status !== "active") return;
      conversation.status = "ended";
      conversation.endedAt = Date.now();
      conversation.participantIds.forEach((id) => {
        const player = session.participants.get(id);
        if (player) player.conversationId = null;
      });
      conversation.participantIds = [];
    });
    session.rooms.forEach((room) => { room.participantIds = []; });
    session.participants.forEach((player) => {
      player.conversationId = null;
      player.roomId = "town-square";
      if (!player.isStoryteller) session.rooms.get("town-square").participantIds.push(player.id);
    });
  }

  getState(sessionId, viewerId) {
    const session = this._session(sessionId);
    const viewer = this._player(session, viewerId);
    const hidePresence = session.phase === "night" && !viewer.isStoryteller;
    const rooms = [];
    session.rooms.forEach((room) => {
      rooms.push({
        id: room.id, name: room.name, kind: room.kind,
        participantIds: hidePresence ? undefined : room.participantIds.slice(),
      });
    });
    const conversations = [];
    if (!hidePresence) {
      session.conversations.forEach((conversation) => {
        if (conversation.status === "active" &&
          (viewer.isStoryteller || conversation.participantIds.includes(viewerId))) {
          conversations.push({
            id: conversation.id, kind: conversation.kind,
            participantIds: conversation.participantIds.slice(),
          });
        }
      });
    }
    return {
      phase: session.phase,
      rooms,
      conversations,
      pendingPings: Array.from(session.pings.values())
        .filter((ping) => ping.recipientId === viewerId)
        .map((ping) => Object.assign({}, ping)),
      currentRoomId: viewer.roomId,
      currentConversationId: viewer.conversationId,
      participants: hidePresence ? undefined :
        Array.from(session.participants.values()).map((player) => ({
          id: player.id, displayName: player.displayName,
          isStoryteller: player.isStoryteller,
        })),
    };
  }

  getMessageRecipients(sessionId, senderId, conversationId) {
    const session = this._session(sessionId);
    const sender = this._player(session, senderId);
    if (conversationId) {
      const conversation = session.conversations.get(conversationId);
      if (!conversation || conversation.status !== "active" ||
        !conversation.participantIds.includes(senderId)) {
        throw new Error("You cannot send messages to this conversation");
      }
      return conversation.participantIds.filter((id) => id !== senderId);
    }
    if (!sender.roomId) throw new Error("You are not in an open room");
    const room = session.rooms.get(sender.roomId);
    if (!room) throw new Error("Open room no longer exists");
    return room.participantIds.filter((id) => id !== senderId);
  }
}

module.exports = VoiceManager;
