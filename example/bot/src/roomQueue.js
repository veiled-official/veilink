export class RoomQueue {
  constructor() {
    this.rooms = new Map();
  }

  get(roomId) {
    let room = this.rooms.get(roomId);
    if (!room) {
      room = { tracks: [], current: null, textLaneId: null, voiceLaneId: null };
      this.rooms.set(roomId, room);
    }
    return room;
  }

  delete(roomId) {
    this.rooms.delete(roomId);
  }
}
