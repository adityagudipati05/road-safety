import { useCallback, useState } from 'react';
import { api } from '../api/client.js';
import { useCaseContext } from '../context/CaseContext.jsx';

export function useChat() {
  const { sessionId, applyChatResponse } = useCaseContext();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  const sendMessage = useCallback(
    async (text, { language = null, useLlm = true } = {}) => {
      const trimmed = (text || '').trim();
      if (!trimmed) return null;
      setSending(true);
      setError(null);
      try {
        const resp = await api.sendChat({
          sessionId,
          message: trimmed,
          language,
          useLlm,
        });
        applyChatResponse(resp);
        return resp;
      } catch (e) {
        setError(e.message);
        return null;
      } finally {
        setSending(false);
      }
    },
    [sessionId, applyChatResponse]
  );

  return { sendMessage, sending, error };
}
