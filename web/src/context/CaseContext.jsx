import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api/client.js';

const CaseContext = createContext(null);

const STORAGE_SESSION_KEY = 'rsdt_session_id_v2';
const STORAGE_THEME_KEY = 'rsdt_theme_v2';

export function CaseProvider({ children }) {
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState(null);
  const [registry, setRegistry] = useState(null);
  const [sessionId, setSessionId] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_SESSION_KEY) || null;
    } catch {
      return null;
    }
  });
  const [cases, setCases] = useState([]);
  const [activeCaseId, setActiveCaseId] = useState(null);
  const [activeCase, setActiveCase] = useState(null);
  const [activeResult, setActiveResult] = useState(null);
  const [messages, setMessages] = useState([]);
  const [readiness, setReadiness] = useState({});
  const [intake, setIntake] = useState(null);
  const [lastDiff, setLastDiff] = useState(null);
  const [nextQuestions, setNextQuestions] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [mode, setMode] = useState('dry');
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) || 'night';
    } catch {
      return 'night';
    }
  });
  const [draftPrompt, setDraftPrompt] = useState('');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'high-contrast') {
      root.setAttribute('data-theme', 'high-contrast');
    } else {
      root.removeAttribute('data-theme');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'night' ? 'high-contrast' : 'night'));
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .getHealth()
      .then((h) => {
        if (!cancelled) setHealth(h);
      })
      .catch((e) => {
        if (!cancelled) setHealthError(e.message);
      });
    api
      .getRegistry()
      .then((r) => {
        if (!cancelled) setRegistry(r);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const syncFromSession = useCallback(async (sid) => {
    if (!sid) return;
    try {
      const s = await api.getSession(sid);
      const caseList = Array.isArray(s.cases) ? s.cases : Object.values(s.cases || {});
      setCases(caseList);
      setMessages(s.messages || []);
      const aid = s.active_case_id || null;
      setActiveCaseId(aid);
      const foundCase = caseList.find((c) => c.case_id === aid) || null;
      setActiveCase(foundCase);
      const res = aid ? (s.results || {})[aid] || s.active_result || null : null;
      setActiveResult(res);
      if (aid) {
        try {
          const r = await api.getCaseReadiness(aid);
          setReadiness(r.tabs || {});
          setIntake(r.intake || null);
        } catch {
          setReadiness(res?.readiness || {});
          setIntake(res?.intake || null);
        }
      } else {
        setReadiness({});
        setIntake(null);
      }
    } catch {
      // Session expired or backend unavailable -> reset cleanly
      setSessionId(null);
      setCases([]);
      setActiveCaseId(null);
      setActiveCase(null);
      setActiveResult(null);
      setMessages([]);
      setReadiness({});
      setIntake(null);
    }
  }, []);

  useEffect(() => {
    if (sessionId) {
      syncFromSession(sessionId);
    }
  }, [sessionId, syncFromSession]);

  const applyChatResponse = useCallback((resp) => {
    if (resp.session_id) {
      setSessionId(resp.session_id);
      try {
        localStorage.setItem(STORAGE_SESSION_KEY, resp.session_id);
      } catch {
        // ignore
      }
    }
    setActiveCaseId(resp.active_case_id || null);
    setActiveCase(resp.case || null);
    setActiveResult(resp.result || null);
    setLastDiff(resp.diff || null);
    setNextQuestions(resp.next_questions || []);
    setWarnings(resp.warnings || []);
    if (resp.result?.readiness) setReadiness(resp.result.readiness);
    if (resp.result?.intake) setIntake(resp.result.intake);
    if (resp.session_id) {
      api
        .getSession(resp.session_id)
        .then((s) => {
          const caseList = Array.isArray(s.cases) ? s.cases : Object.values(s.cases || {});
          setCases(caseList);
          setMessages(s.messages || []);
        })
        .catch(() => {});
    }
  }, []);

  const selectCase = useCallback(
    async (cid) => {
      if (!sessionId || !cid) return;
      setActiveCaseId(cid);
      const found = cases.find((c) => c.case_id === cid) || null;
      setActiveCase(found);
      try {
        const s = await api.getSession(sessionId);
        const res = (s.results || {})[cid] || null;
        setActiveResult(res);
        const r = await api.getCaseReadiness(cid);
        setReadiness(r.tabs || {});
        setIntake(r.intake || null);
      } catch {
        // ignore
      }
    },
    [sessionId, cases]
  );

  const patchCaseField = useCallback(
    async (fields, conditions = {}, label = null) => {
      if (!activeCaseId) return null;
      const resp = await api.patchCase(activeCaseId, {
        fields,
        conditionsForSeverity: conditions,
        label,
      });
      setActiveCase(resp.case || null);
      setActiveResult(resp.result || null);
      if (resp.result?.readiness) setReadiness(resp.result.readiness);
      if (resp.result?.intake) setIntake(resp.result.intake);
      if (resp.result?.next_questions) setNextQuestions(resp.result.next_questions);
      if (sessionId) {
        api.getSession(sessionId).then((s) => setCases(s.cases || [])).catch(() => {});
      }
      return resp;
    },
    [activeCaseId, sessionId]
  );

  const resetSession = useCallback(async () => {
    if (sessionId) {
      try {
        await api.deleteSession(sessionId);
      } catch {
        // ignore
      }
    }
    try {
      localStorage.removeItem(STORAGE_SESSION_KEY);
    } catch {
      // ignore
    }
    setSessionId(null);
    setCases([]);
    setActiveCaseId(null);
    setActiveCase(null);
    setActiveResult(null);
    setMessages([]);
    setReadiness({});
    setIntake(null);
    setLastDiff(null);
    setNextQuestions([]);
    setWarnings([]);
  }, [sessionId]);

  return (
    <CaseContext.Provider
      value={{
        health,
        healthError,
        registry,
        sessionId,
        cases,
        activeCaseId,
        activeCase,
        activeResult,
        messages,
        readiness,
        intake,
        lastDiff,
        nextQuestions,
        warnings,
        mode,
        setMode,
        theme,
        toggleTheme,
        draftPrompt,
        setDraftPrompt,
        applyChatResponse,
        selectCase,
        patchCaseField,
        syncFromSession,
        resetSession,
      }}
    >
      {children}
    </CaseContext.Provider>
  );
}

export function useCaseContext() {
  const ctx = useContext(CaseContext);
  if (!ctx) throw new Error('useCaseContext must be used inside CaseProvider');
  return ctx;
}
