import { wsService } from '../../services/websocketService';
import type { CheckUserRequest, GetPeopleChatMessagesRequest } from '../../types/chat.type';

// Tên event theo JSON request/response trong tài liệu API.
export const PEOPLE_CHAT_HISTORY_EVENT = 'CHAT_PEOPLE_GET_MES';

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

// Đăng ký listener cho PEOPLE_CHAT_HISTORY_EVENT trước khi gửi yêu cầu.
export const getPeopleChatMessagesWithWebSocket = (
  name: string,
  page: number = 1,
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
      event: PEOPLE_CHAT_HISTORY_EVENT,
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
