import {useCallback, useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {useNavigate} from 'react-router-dom';
import {useAppSelector, useAppDispatch} from '../store/hooks';
import {logout, authSuccess, sessionInterrupted} from '../features/auth/userReducer';
import {wsService} from '../services/websocketService';
import {reLoginWithWebSocket, logoutWithWebSocket} from '../features/auth/authAPI';
import type {
    GetUserListResponse,
    ConversationType,
    WebSocketResponse,
    Message,
    CreateRoomResponse,
    JoinRoomResponse,
    OutRoomResponse,
    SendChatResponse,
} from '../types/chat.type';
import type {AuthResponse} from '../types/user.type';
import {
    getUserListWithWebSocket,
    getPeopleChatMessagesWithWebSocket,
    getRoomChatMessagesWithWebSocket,
    PEOPLE_CHAT_HISTORY_EVENT,
    ROOM_CHAT_HISTORY_EVENT,
    LEGACY_CHAT_HISTORY_EVENT,
    createRoomWithWebSocket,
    joinRoomWithWebSocket,
    outRoomWithWebSocket,
    sendChatWithWebSocket,
    SEND_CHAT_EVENT,
} from '../features/chat/chatAPI';
import type {RoomOperation} from '../features/chat/chatReducer';
import {
    chatCleared,
    getConversationKey,
    historyLoadStarted,
    historyLoadSucceeded,
    historyLoadFailed,
    olderHistoryLoadStarted,
    olderHistoryLoadSucceeded,
    olderHistoryLoadFailed,
    conversationSelected,
    conversationListFailed,
    conversationListStarted,
    conversationListSucceeded,
    roomOperationFailed,
    roomOperationReset,
    roomOperationStarted,
    roomOperationSucceeded,
    historyMessagesReceived,
    messageSendStarted,
    messageSendSucceeded,
    messageSendFailed,
} from '../features/chat/chatReducer';
import ConversationList from '../features/chat/components/ConversationList';
import CreateRoomModal from '../features/chat/components/CreateRoomModal';
import JoinRoomModal from '../features/chat/components/JoinRoomModal';
import LeaveRoomModal from '../features/chat/components/LeaveRoomModal';
import PeopleMessageHistory from '../features/chat/components/PeopleMessageHistory';
import RoomMessageHistory from '../features/chat/components/RoomMessageHistory';

const emptyRoomNameMessage: Record<RoomOperation, string> = {
    create: 'Vui lòng nhập tên phòng.',
    join: 'Vui lòng nhập tên phòng.',
    leave: 'Vui lòng chọn phòng muốn rời.',
};

const HISTORY_TIMEOUT_MS = 15000;
const HISTORY_PAGE_SIZE = 50;
const LEAVE_ROOM_TIMEOUT_MS = 15000;
const EMPTY_MESSAGES: Message[] = [];
let historyQueue: Promise<void> = Promise.resolve();

const getErrorMessage = (error: unknown, fallback: string): string =>
    error instanceof Error ? error.message : fallback;

const isMessage = (value: unknown): value is Message => {
    if (typeof value !== 'object' || value === null) return false;

    const message = value as Record<string, unknown>;
    return Number.isInteger(message.id) &&
        typeof message.name === 'string' &&
        typeof message.to === 'string' &&
        typeof message.mes === 'string' &&
        typeof message.createAt === 'string' &&
        (message.type === 0 || message.type === 1);
};

const getChatHistory = (
    type: ConversationType,
    name: string,
    currentUsername: string,
    signal: AbortSignal,
    page: number,
): Promise<Message[]> => {
    const target = name.trim();
    const event = type === 0 ? PEOPLE_CHAT_HISTORY_EVENT : ROOM_CHAT_HISTORY_EVENT;
    const request = historyQueue.then(() => {
        signal.throwIfAborted();

        return new Promise<Message[]>((resolve, reject) => {
            let timeoutId: ReturnType<typeof setTimeout>;
            let usingLegacyEvent = false;

            const finish = (error: Error | null, messages: Message[] = []) => {
                clearTimeout(timeoutId);
                wsService.off(event, handleResponse);
                wsService.off(LEGACY_CHAT_HISTORY_EVENT, handleResponse);

                if (signal.aborted) reject(signal.reason);
                else if (error) reject(error);
                else resolve(messages);
            };

            const sendRequest = () => {
                timeoutId = setTimeout(() => {
                    if (!usingLegacyEvent && !signal.aborted) {
                        tryLegacyEvent();
                        return;
                    }
                    finish(new Error('Máy chủ chưa phản hồi lịch sử tin nhắn. Vui lòng thử lại.'));
                }, HISTORY_TIMEOUT_MS);

                try {
                    if (type === 0) {
                        getPeopleChatMessagesWithWebSocket(target, page, usingLegacyEvent ? LEGACY_CHAT_HISTORY_EVENT : PEOPLE_CHAT_HISTORY_EVENT,);
                    } else {
                        getRoomChatMessagesWithWebSocket(target, page, usingLegacyEvent ? LEGACY_CHAT_HISTORY_EVENT : ROOM_CHAT_HISTORY_EVENT);
                    }
                } catch (error) {
                    finish(new Error(getErrorMessage(error, 'Không thể gửi yêu cầu lấy lịch sử.')));
                }
            };

            const tryLegacyEvent = () => {
                clearTimeout(timeoutId);
                usingLegacyEvent = true;
                sendRequest();
            };

            const handleResponse = (response: WebSocketResponse<unknown>) => {
                if (response.event === LEGACY_CHAT_HISTORY_EVENT && !usingLegacyEvent) return;

                if (response.status === 'error') {
                    const unsupportedEvent = /\b(event|action|command)\b/i.test(response.mes) && /\b(unknown|invalid|unsupported|not supported|not found)\b/i.test(response.mes);
                    if (unsupportedEvent && !usingLegacyEvent && !signal.aborted) {
                        tryLegacyEvent();
                        return;
                    }
                    finish(new Error(response.mes || 'Không thể tải lịch sử tin nhắn.'));
                    return;
                }
                if (response.status !== 'success') return;

                let messages: unknown;
                if (type === 0) {
                    if (!Array.isArray(response.data)) return;
                    messages = response.data;
                } else {
                    const data = response.data;
                    if (!data || typeof data !== 'object' || !('name' in data) || data.name !== target) return;
                    messages = 'chatMess' in data ? data.chatMess : 'chatData' in data ? data.chatData : undefined;
                }

                if (!Array.isArray(messages) || !messages.every(isMessage)) {
                    finish(new Error('Dữ liệu lịch sử tin nhắn không hợp lệ.'));
                    return;
                }

                const belongsToConversation = messages.every((message) => {
                    if (type === 1) return message.type === 1 && message.to === target;
                    return message.type === 0 && (
                        (message.name === target && message.to === currentUsername) ||
                        (message.name === currentUsername && message.to === target)
                    );
                });
                if (belongsToConversation) finish(null, messages);
            };

            wsService.on(event, handleResponse);
            wsService.on(LEGACY_CHAT_HISTORY_EVENT, handleResponse);
            sendRequest();
        });
    });

    historyQueue = request.then(() => undefined, () => undefined);
    return request;
};

export default function ChatPage() {
    const navigate = useNavigate();
    const dispatch = useAppDispatch();
    const {isAuthenticated, user} = useAppSelector((state) => state.user);
    const selectedConversation = useAppSelector((state) => state.chat.selectedConversation,);
    const {conversations, conversationStatus, conversationError,} = useAppSelector((state) => state.chat);
    const isLoadingConversations = conversationStatus === 'loading';
    const [drafts, setDrafts] = useState<Record<string, string>>({});
    const sends = useAppSelector((state) => state.chat.sends);
    const pendingSend = useRef<{ key: string; controller: AbortController } | null>(null);

    const refreshConversations = useCallback(() => {
        if (!isAuthenticated) return;

        dispatch(conversationListStarted());
        getUserListWithWebSocket();
    }, [dispatch, isAuthenticated]);

    useEffect(() => {
        if (!isAuthenticated) return;

        const handleGetUserList = (response: GetUserListResponse) => {
            console.log('[GET_USER_LIST] Response:', response);

            if (response.status === 'success') {
                dispatch(conversationListSucceeded(response.data));
                return;
            }

            dispatch(conversationListFailed(response.mes || 'Không thể tải danh sách trò chuyện.',));
        };

        wsService.on('GET_USER_LIST', handleGetUserList);
        refreshConversations();

        return () => {
            wsService.off('GET_USER_LIST', handleGetUserList);
        };
    }, [dispatch, isAuthenticated, refreshConversations]);

    useEffect(() => {
        if (conversationStatus !== 'loading') return;
        const timeoutId = setTimeout(() => {
            dispatch(conversationListFailed('Máy chủ chưa phản hồi danh sách trò chuyện. Vui lòng tải lại.'));
        }, HISTORY_TIMEOUT_MS);
        return () => clearTimeout(timeoutId);
    }, [dispatch, conversationStatus]);

    const operations = useAppSelector((state) => state.chat.roomOperations);

    useEffect(() => {

        const handleCreateRoom = (response: CreateRoomResponse) => {
            console.log('[CREATE_ROOM] Response:', response);

            if (response.status === 'success') {
                dispatch(roomOperationSucceeded({
                    operation: 'create',
                    message: `Đã tạo phòng “${response.data.name}” thành công.`,
                }));
                refreshConversations();
                return;
            }

            dispatch(roomOperationFailed({
                operation: 'create',
                message: response.mes || 'Không thể tạo phòng chat.',
            }));
        };

        const handleJoinRoom = (response: JoinRoomResponse) => {
            console.log('[JOIN_ROOM] Response:', response);

            if (response.status === 'success') {
                dispatch(roomOperationSucceeded({
                    operation: 'join',
                    message: `Đã tham gia phòng “${response.data.name}” thành công.`,
                }));
                refreshConversations();
                return;
            }

            dispatch(roomOperationFailed({
                operation: 'join',
                message: response.mes || 'Không thể tham gia phòng chat.',
            }));
        };

        const handleOutRoom = (response: OutRoomResponse) => {
            console.log('[OUT_ROOM] Response:', response);

            if (response.status === 'success') {

                const message = typeof response.data === 'string' ? response.data : response.data?.mes;
                dispatch(roomOperationSucceeded({
                    operation: 'leave',
                    message: message || 'Đã rời phòng thành công.',
                }));
                refreshConversations();
                return;
            }

            dispatch(roomOperationFailed({
                operation: 'leave',
                message: response.mes || 'Không thể rời phòng chat.',
            }));
        };

        wsService.on('CREATE_ROOM', handleCreateRoom);
        wsService.on('JOIN_ROOM', handleJoinRoom);
        wsService.on('OUT_ROOM', handleOutRoom);

        return () => {
            wsService.off('CREATE_ROOM', handleCreateRoom);
            wsService.off('JOIN_ROOM', handleJoinRoom);
            wsService.off('OUT_ROOM', handleOutRoom);
        };
    }, [dispatch, refreshConversations]);

    useEffect(() => {
        const timeoutIds = (Object.keys(operations) as RoomOperation[])
            .filter((operation) => operations[operation].status === 'loading')
            .map((operation) => setTimeout(() => {
                dispatch(roomOperationFailed({
                    operation,
                    message: 'Máy chủ chưa phản hồi thao tác phòng. Vui lòng tải lại danh sách trước khi thử lại.'
                }));
            }, LEAVE_ROOM_TIMEOUT_MS));
        return () => timeoutIds.forEach(clearTimeout);
    }, [dispatch, operations]);

    const runOperation = useCallback((operation: RoomOperation, name: string) => {
        const roomName = name.trim();

        if (!roomName) {
            dispatch(roomOperationFailed({
                operation,
                roomName,
                message: emptyRoomNameMessage[operation],
            }));
            return;
        }

        dispatch(roomOperationStarted({operation, roomName}));

        try {
            if (operation === 'create') createRoomWithWebSocket(roomName);
            else if (operation === 'join') joinRoomWithWebSocket(roomName);
            else outRoomWithWebSocket(roomName);
        } catch (error) {
            dispatch(roomOperationFailed({
                operation,
                roomName,
                message: error instanceof Error
                    ? error.message
                    : 'Không thể gửi yêu cầu đến máy chủ.',
            }));
        }
    }, [dispatch]);

    const resetOperation = useCallback((operation: RoomOperation) => {
        dispatch(roomOperationReset(operation));
    }, [dispatch]);

    const createRoom = (name: string) => runOperation('create', name);
    const joinRoom = (name: string) => runOperation('join', name);
    const leaveRoom = (name: string) => runOperation('leave', name);

    useEffect(() => {
        const handleSessionInterrupted = () => {
            const pending = pendingSend.current;
            if (pending) {
                pending.controller.abort();
                dispatch(messageSendFailed({
                    key: pending.key,
                    error: 'Kết nối bị gián đoạn. Hãy kiểm tra lịch sử trước khi gửi lại.'
                }));
                pendingSend.current = null;
            }
            dispatch(sessionInterrupted());
        };
        wsService.on('connection_closed', handleSessionInterrupted);
        wsService.on('AUTH', handleSessionInterrupted);
        return () => {
            wsService.off('connection_closed', handleSessionInterrupted);
            wsService.off('AUTH', handleSessionInterrupted);
        };
    }, [dispatch]);

    useEffect(() => {
        wsService.connect();
        const savedUsername = localStorage.getItem('chat_username');
        const reLoginCode = localStorage.getItem('re_login_code');
        const handleReLoginResponse = (response: AuthResponse) => {
            if (response.status === 'success') {
                if (response.data && response.data.RE_LOGIN_CODE) localStorage.setItem('re_login_code', response.data.RE_LOGIN_CODE);
                const currentUsername = localStorage.getItem('chat_username') || 'User';
                dispatch(authSuccess({
                    user: {
                        id_user: 0,
                        role_id: 0,
                        username: currentUsername,
                        full_name: currentUsername,
                    }, re_login_code: response.data?.RE_LOGIN_CODE
                }));
                console.log('[RE_LOGIN] Khôi phục phiên thành công!');
            } else {
                console.warn('[RE_LOGIN] Phiên đăng nhập hết hạn:', response.mes);
                localStorage.clear();
                dispatch(chatCleared());
                dispatch(logout());
                navigate('/login');
            }
        };
        wsService.on('RE_LOGIN', handleReLoginResponse);
        if (!isAuthenticated && savedUsername && reLoginCode) reLoginWithWebSocket(savedUsername, reLoginCode, dispatch);
        else if (!isAuthenticated) navigate('/login');
        const timeoutId = !isAuthenticated ? setTimeout(() => {
            dispatch(chatCleared());
            dispatch(logout());
            navigate('/login');
        }, HISTORY_TIMEOUT_MS) : undefined;
        return () => {
            clearTimeout(timeoutId);
            wsService.off('RE_LOGIN', handleReLoginResponse);
        };
    }, [isAuthenticated, dispatch, navigate]);

    const currentUsername = user?.username || localStorage.getItem('chat_username') || '';
    const historyName = selectedConversation?.name || '';
    const historyType = selectedConversation?.type;
    const historyKey = historyType === undefined ? '' : getConversationKey(historyType, historyName);
    const selectedHistory = useAppSelector((state) => state.chat.histories[historyKey]);
    const initialHistoryRequest = useRef<AbortController | null>(null);
    const olderHistoryRequest = useRef<AbortController | null>(null);
    const canLoadHistory = isAuthenticated && historyName !== '' && currentUsername !== '' && historyType !== undefined;

    const requestSelectedHistory = useCallback((signal: AbortSignal, page = 1): Promise<Message[]> => {
        if (historyType === undefined) return Promise.reject(new Error('Chưa chọn cuộc trò chuyện.'));
        return getChatHistory(historyType, historyName, currentUsername, signal, page);
    }, [historyType, historyName, currentUsername]);

    const loadInitialHistory = useCallback(() => {
        if (!canLoadHistory || historyType === undefined) return;

        initialHistoryRequest.current?.abort();
        olderHistoryRequest.current?.abort();
        olderHistoryRequest.current = null;

        const controller = new AbortController();
        initialHistoryRequest.current = controller;
        dispatch(historyLoadStarted({key: historyKey, name: historyName, type: historyType}));

        requestSelectedHistory(controller.signal).then(
            (messages) => {
                if (controller.signal.aborted) return;
                dispatch(historyLoadSucceeded({key: historyKey, messages, pageSize: HISTORY_PAGE_SIZE}));
            },
            (error: unknown) => {
                if (controller.signal.aborted) return;
                dispatch(historyLoadFailed({
                    key: historyKey,
                    error: getErrorMessage(error, 'Không thể tải lịch sử tin nhắn.'),
                }));
            },
        ).finally(() => {
            if (initialHistoryRequest.current === controller) initialHistoryRequest.current = null;
        });
    }, [canLoadHistory, historyType, dispatch, historyKey, historyName, requestSelectedHistory]);

    useEffect(() => {
        loadInitialHistory();

        return () => {
            initialHistoryRequest.current?.abort();
            initialHistoryRequest.current = null;
            olderHistoryRequest.current?.abort();
            olderHistoryRequest.current = null;
        };
    }, [loadInitialHistory]);

    const loadOlderHistory = useCallback(() => {
        if (!canLoadHistory || !selectedHistory || selectedHistory.status !== 'succeeded' ||
            !selectedHistory.hasMore || initialHistoryRequest.current || olderHistoryRequest.current) return false;

        const controller = new AbortController();
        const nextPage = selectedHistory.page + 1;
        olderHistoryRequest.current = controller;
        dispatch(olderHistoryLoadStarted(historyKey));

        requestSelectedHistory(controller.signal, nextPage).then(
            (messages) => {
                if (controller.signal.aborted) return;
                dispatch(olderHistoryLoadSucceeded({
                    key: historyKey, messages, page: nextPage, pageSize: HISTORY_PAGE_SIZE,
                }));
            },
            (error: unknown) => {
                if (controller.signal.aborted) return;
                dispatch(olderHistoryLoadFailed({
                    key: historyKey,
                    error: getErrorMessage(error, 'Không thể tải tin nhắn cũ.'),
                }));
            },
        ).finally(() => {
            if (olderHistoryRequest.current === controller) olderHistoryRequest.current = null;
        });
        return true;
    }, [canLoadHistory, selectedHistory, dispatch, historyKey, requestSelectedHistory]);

    const historyMessages = selectedHistory?.messages ?? EMPTY_MESSAGES;
    const isHistoryLoading = canLoadHistory && (!selectedHistory || selectedHistory.status === 'loading');

    const handleSendMessage = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const draft = drafts[historyKey] || '';
        const mes = draft.trim();
        if (!canLoadHistory || historyType === undefined || !mes || pendingSend.current ||
            selectedHistory?.status !== 'succeeded') return;

        const type = historyType;
        const name = historyName;
        const key = historyKey;
        const previousIds = new Set(historyMessages.map((message) => message.id));
        const controller = new AbortController();
        pendingSend.current = {key, controller};
        dispatch(messageSendStarted(key));
        const timeoutId = setTimeout(() => {
            if (controller.signal.aborted) return;
            controller.abort();
            pendingSend.current = null;
            dispatch(messageSendFailed({
                key,
                error: 'Chưa xác nhận được tin đã gửi. Hãy tải lại lịch sử trước khi gửi lại.'
            }));
        }, HISTORY_TIMEOUT_MS);

        try {
            sendChatWithWebSocket(type === 0 ? 'people' : 'room', name, mes);
            for (let attempt = 0; attempt < 3; attempt += 1) {
                const messages = await getChatHistory(type, name, currentUsername, controller.signal, 1);
                if (controller.signal.aborted) return;
                dispatch(historyMessagesReceived({name, type, messages}));
                if (messages.some((message) => !previousIds.has(message.id) &&
                    message.name === currentUsername && message.to === name && message.mes === mes)) {
                    dispatch(messageSendSucceeded(key));
                    setDrafts((current) => current[key] === draft ? {...current, [key]: ''} : current);
                    refreshConversations();
                    return;
                }
                await new Promise((resolve) => setTimeout(resolve, 500));
            }
            throw new Error('Chưa thấy tin nhắn trong lịch sử. Hãy tải lại lịch sử trước khi gửi lại.');
        } catch (error) {
            if (!controller.signal.aborted) {
                dispatch(messageSendFailed({key, error: getErrorMessage(error, 'Không thể gửi tin nhắn.')}));
            }
        } finally {
            clearTimeout(timeoutId);
            if (pendingSend.current?.controller === controller) pendingSend.current = null;
        }
    };

    useEffect(() => {
        if (!isAuthenticated) return;
        const controller = new AbortController();
        const handleIncomingMessage = (response: SendChatResponse) => {
            if (response.status === 'error') {
                const pending = pendingSend.current;
                if (pending) {
                    pending.controller.abort();
                    dispatch(messageSendFailed({key: pending.key, error: response.mes || 'Không thể gửi tin nhắn.'}));
                    pendingSend.current = null;
                }
                return;
            }
            const message = response.data;
            if (!message || (message.type !== 0 && message.type !== 1) ||
                typeof message.name !== 'string' || typeof message.to !== 'string') return;
            if (message.type === 0 && message.name !== currentUsername && message.to !== currentUsername) return;

            refreshConversations();
            const name = message.type === 1 ? message.to :
                message.name === currentUsername ? message.to : message.name;
            if (historyType !== message.type || historyName !== name ||
                (message.name === currentUsername && pendingSend.current)) return;

            getChatHistory(message.type, name, currentUsername, controller.signal, 1).then(
                (messages) => {
                    if (!controller.signal.aborted) dispatch(historyMessagesReceived({
                        name,
                        type: message.type,
                        messages
                    }));
                },
                () => {
                },
            );
        };
        wsService.on(SEND_CHAT_EVENT, handleIncomingMessage);
        return () => {
            controller.abort();
            wsService.off(SEND_CHAT_EVENT, handleIncomingMessage);
        };
    }, [dispatch, isAuthenticated, currentUsername, historyName, historyType, refreshConversations]);

    useEffect(() => () => {
        pendingSend.current?.controller.abort();
        pendingSend.current = null;
    }, []);

    const isSending = Object.values(sends).some((send) => send.status === 'loading');
    const sendState = sends[historyKey];

    const handleLogout = () => {
        logoutWithWebSocket();
        dispatch(chatCleared());
        dispatch(logout());
        localStorage.clear();
        navigate('/login');
    };

    return (
        <div className="container-fluid vh-100 d-flex flex-column bg-light p-0">
            <nav className="navbar navbar-expand-lg navbar-dark px-4 shadow-sm" style={{backgroundColor: '#7C3AED'}}>
                <a className="navbar-brand fw-bold" href="#"><i className="bi bi-chat-dots-fill me-2"></i> App Chat
                    WebSocket </a>
                <div className="ms-auto d-flex align-items-center">
                    <span
                        className="text-white me-3">Xin chào, <strong>{user?.full_name || user?.username || localStorage.getItem('chat_username') || 'Người dùng'}</strong></span>
                    <button className="btn btn-outline-light btn-sm" onClick={handleLogout}><i
                        className="bi bi-box-arrow-right me-1"></i> Đăng xuất
                    </button>
                </div>
            </nav>
            {!isAuthenticated &&
                <div className="alert alert-info m-0 py-2" role="status">Đang khôi phục phiên đăng nhập...</div>}

            <div className="container-fluid flex-grow-1 p-4 overflow-hidden">
                <div className="row h-100 bg-white rounded-4 shadow-sm overflow-hidden">
                    <div className="col-md-4 border-end p-3 d-flex flex-column" style={{height: 'calc(100vh - 100px)'}}>
                        <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
                            <h5 className="fw-bold mb-0" style={{color: '#211A2E'}}>Trò chuyện</h5>
                            <div className="d-flex gap-2">
                                <button
                                    className="btn btn-outline-secondary btn-sm"
                                    type="button"
                                    data-bs-toggle="modal"
                                    data-bs-target="#joinRoomModal"
                                    onClick={() => resetOperation('join')}
                                >
                                    <i className="bi bi-box-arrow-in-right me-1"></i>
                                    Tham gia
                                </button>
                                <button
                                    className="btn btn-custom-primary btn-sm"
                                    type="button"
                                    data-bs-toggle="modal"
                                    data-bs-target="#createRoomModal"
                                    onClick={() => resetOperation('create')}
                                >
                                    <i className="bi bi-plus-circle me-1"></i>
                                    Tạo phòng
                                </button>
                            </div>
                        </div>
                        <ConversationList
                            conversations={conversations}
                            selectedConversation={selectedConversation}
                            isLoading={isLoadingConversations}
                            error={conversationError}
                            onSelect={(conversation) => dispatch(conversationSelected(conversation))}
                            onRefresh={refreshConversations}
                        />
                    </div>

                    <div className="col-md-8 d-flex flex-column p-0" style={{height: 'calc(100vh - 100px)'}}>
                        <div
                            className="p-3 border-bottom bg-white d-flex align-items-center justify-content-between gap-3">
              <span className="fw-bold text-truncate" style={{color: '#7C3AED'}}>
                <i className={`bi ${selectedConversation?.type === 0 ? 'bi-person-fill' : 'bi-hash'} me-1`}></i>
                  {selectedConversation?.name || 'Chọn một cuộc trò chuyện'}
              </span>
                            {selectedConversation?.type === 1 && (
                                <button
                                    className="btn btn-outline-danger btn-sm flex-shrink-0"
                                    type="button"
                                    data-bs-toggle="modal"
                                    data-bs-target="#leaveRoomModal"
                                    onClick={() => resetOperation('leave')}
                                >
                                    <i className="bi bi-box-arrow-right me-1"></i>
                                    Rời phòng
                                </button>
                            )}
                        </div>
                        <div className="flex-grow-1 p-3 overflow-auto bg-light" style={{minHeight: 0}}>
                            {selectedConversation?.type === 0 ? (
                                <PeopleMessageHistory
                                    key={selectedConversation.name}
                                    name={selectedConversation.name}
                                    currentUsername={currentUsername}
                                    enabled={isAuthenticated}
                                    messages={historyMessages}
                                    isLoading={isHistoryLoading}
                                    error={selectedHistory?.error ?? null}
                                    hasMore={selectedHistory?.hasMore ?? false}
                                    isLoadingOlder={selectedHistory?.isLoadingOlder ?? false}
                                    olderError={selectedHistory?.olderError ?? null}
                                    onRetry={loadInitialHistory}
                                    onLoadOlder={loadOlderHistory}
                                />
                            ) : selectedConversation?.type === 1 ? (
                                <RoomMessageHistory
                                    key={selectedConversation.name}
                                    name={selectedConversation.name}
                                    currentUsername={currentUsername}
                                    enabled={isAuthenticated}
                                    messages={historyMessages}
                                    isLoading={isHistoryLoading}
                                    error={selectedHistory?.error ?? null}
                                    hasMore={selectedHistory?.hasMore ?? false}
                                    isLoadingOlder={selectedHistory?.isLoadingOlder ?? false}
                                    olderError={selectedHistory?.olderError ?? null}
                                    onRetry={loadInitialHistory}
                                    onLoadOlder={loadOlderHistory}
                                />
                            ) : (
                                <div className="text-center text-muted my-auto"><p>Chọn một đoạn chat để bắt đầu nhắn
                                    tin qua WebSocket.</p></div>
                            )}
                        </div>

                        <div className="p-3 bg-white border-top">
                            <form onSubmit={handleSendMessage}>
                                <div className="input-group">
                                    <input type="text" className="form-control" placeholder="Nhập tin nhắn..."
                                           aria-label="Nội dung tin nhắn"
                                           value={drafts[historyKey] || ''}
                                           onChange={(event) => setDrafts((current) => ({
                                               ...current,
                                               [historyKey]: event.target.value
                                           }))}
                                           disabled={!canLoadHistory || selectedHistory?.status !== 'succeeded' || isSending}/>
                                    <button className="btn btn-custom-primary" type="submit"
                                            disabled={!canLoadHistory || selectedHistory?.status !== 'succeeded' || isSending || !drafts[historyKey]?.trim()}>
                                        <i className="bi bi-send-fill me-1"></i>{isSending ? 'Đang gửi...' : 'Gửi'}
                                    </button>
                                </div>
                            </form>
                            <div className="small mt-1" aria-live="polite">
                                {sendState?.error &&
                                    <span className="text-danger" role="alert">{sendState.error}</span>}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <CreateRoomModal
                operation={operations.create}
                onCreate={createRoom}
                onReset={() => resetOperation('create')}
            />
            <JoinRoomModal
                operation={operations.join}
                onJoin={joinRoom}
                onReset={() => resetOperation('join')}
            />
            <LeaveRoomModal
                roomName={selectedConversation?.type === 1 ? selectedConversation.name : null}
                operation={operations.leave}
                onLeave={leaveRoom}
            />
        </div>
    );
}
