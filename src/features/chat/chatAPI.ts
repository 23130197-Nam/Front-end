import {wsService} from '../../services/websocketService';
import type {
  CheckUserRequest,
  GetPeopleChatMessagesRequest,
  GetRoomChatMessagesRequest,
  SendChatRequest,
} from '../../types/chat.type';

export const PEOPLE_CHAT_HISTORY_EVENT = 'GET_PEOPLE_CHAT_MES';
export const ROOM_CHAT_HISTORY_EVENT = 'GET_ROOM_CHAT_MES';
export const LEGACY_CHAT_HISTORY_EVENT = 'CHAT_PEOPLE_GET_MES';
export const SEND_CHAT_EVENT = 'SEND_CHAT';
export const CHECK_USER_ONLINE_EVENT = 'CHECK_USER_ONLINE';
export const CHECK_USER_EXIST_EVENT = 'CHECK_USER_EXIST';

export const sendChatWithWebSocket = (type: SendChatRequest['type'], to: string, mes: string): void => {
  const data: SendChatRequest = {type, to: to.trim(), mes: mes.trim()};
  if (!data.to || !data.mes) throw new Error('Vui lòng chọn cuộc trò chuyện và nhập tin nhắn.');

  wsService.send({action: 'onchat', data: {event: SEND_CHAT_EVENT, data}});
};

export const checkUserOnlineWithWebSocket = (username: string): void => {
  const data: CheckUserRequest = {user: username.trim()};
  if (!data.user) throw new Error('Vui lòng nhập tên tài khoản.');

  wsService.send({action: 'onchat', data: {event: CHECK_USER_ONLINE_EVENT, data}});
};

export const checkUserExistWithWebSocket = (username: string): void => {
  const data: CheckUserRequest = {user: username.trim()};
  if (!data.user) throw new Error('Vui lòng nhập tên tài khoản.');

  wsService.send({action: 'onchat', data: {event: CHECK_USER_EXIST_EVENT, data}});
};

export const CHECK_USER_ONLINE_EVENT = 'CHECK_USER_ONLINE';
export const CHECK_USER_EXIST_EVENT = 'CHECK_USER_EXIST';

export const checkUserOnlineWithWebSocket = (username: string): void => {
    const data: CheckUserRequest = {user: username.trim()};
    if (!data.user) throw new Error('Vui lòng nhập tên tài khoản.');

    wsService.send({action: 'onchat', data: {event: CHECK_USER_ONLINE_EVENT, data}});
};

export const checkUserExistWithWebSocket = (username: string): void => {
    const data: CheckUserRequest = {user: username.trim()};
    if (!data.user) throw new Error('Vui lòng nhập tên tài khoản.');

    wsService.send({action: 'onchat', data: {event: CHECK_USER_EXIST_EVENT, data}});
};

export const getUserListWithWebSocket = (): void => {
  wsService.send({
    action: 'onchat',
    data: {
      event: 'GET_USER_LIST',
      data: {},
    },
  });

  console.log('[CHAT_API] Đã gửi yêu cầu GET_USER_LIST');
};

export const getPeopleChatMessagesWithWebSocket = (
    name: string,
    page: number = 1,
    event: typeof PEOPLE_CHAT_HISTORY_EVENT | typeof LEGACY_CHAT_HISTORY_EVENT = PEOPLE_CHAT_HISTORY_EVENT,
): void => {
  const normalizedName = name.trim();

  if (!normalizedName) {
    throw new Error('Vui lòng cung cấp tên người dùng cần lấy lịch sử tin nhắn.');
  }

  if (!Number.isInteger(page) || page < 1) {
    throw new RangeError('Số trang phải là số nguyên lớn hơn hoặc bằng 1.');
  }

  const data: GetPeopleChatMessagesRequest = {
    name: normalizedName,
    page,
  };

  wsService.send({
    action: 'onchat',
    data: {
      event,
      data,
    },
  });

  console.log('[CHAT_API] Yêu cầu lịch sử tin nhắn cá nhân:', data);
};

export const joinRoomWithWebSocket = (name: string): void => {
  wsService.send({
    action: 'onchat',
    data: {
      event: 'JOIN_ROOM',
      data: {
        name,
      },
    },
  });

  console.log('[ROOM_API] Đã gửi yêu cầu JOIN_ROOM:', {name});
};

export const createRoomWithWebSocket = (name: string): void => {
  wsService.send({
    action: 'onchat',
    data: {
      event: 'CREATE_ROOM',
      data: {
        name,
      },
    },
  });

  console.log('[ROOM_API] Đã gửi yêu cầu CREATE_ROOM:', {name});
};

export const outRoomWithWebSocket = (name: string): void => {
  wsService.send({
    action: 'onchat',
    data: {
      event: 'OUT_ROOM',
      data: {
        name,
      },
    },
  });

  console.log('[ROOM_API] Đã gửi yêu cầu OUT_ROOM:', {name});
};

export const getRoomChatMessagesWithWebSocket = (
    name: string,
    page: number = 1,
    event: typeof ROOM_CHAT_HISTORY_EVENT | typeof LEGACY_CHAT_HISTORY_EVENT = ROOM_CHAT_HISTORY_EVENT,
): void => {
  const normalizedName = name.trim();

  if (!normalizedName) {
    throw new Error('Vui lòng cung cấp tên phòng cần lấy lịch sử tin nhắn.');
  }

  if (!Number.isInteger(page) || page < 1) {
    throw new RangeError('Số trang phải là số nguyên lớn hơn hoặc bằng 1.');
  }

  const data: GetRoomChatMessagesRequest = {
    name: normalizedName,
    page,
  };

  wsService.send({
    action: 'onchat',
    data: {
      event,
      data,
    },
  });

  console.log('[ROOM_API] Yêu cầu lịch sử tin nhắn phòng:', data);
};
