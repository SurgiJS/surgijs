/** `react`: elements, hooks, context and the class component base. */
import { Children, cloneElement, createContext, createElement, createRef, forwardRef, Fragment, isValidElement, lazy, memo } from './element.ts';
import { Component, PureComponent } from './component.ts';
import {
  startTransition,
  use,
  useActionState,
  useCallback,
  useContext,
  useDebugValue,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from './hooks.ts';
import { act } from './reconciler.ts';
import { ACTIVITY, PROFILER, STRICT_MODE, SUSPENSE, SUSPENSE_LIST, type ExoticComponent } from './shared.ts';

export const version = '19.3.0';
type WithChildren = { children?: unknown };
export const StrictMode = STRICT_MODE as unknown as ExoticComponent<WithChildren>;
export const Profiler = PROFILER as unknown as ExoticComponent<WithChildren & { id: string; onRender?: (id: string, phase: 'mount' | 'update' | 'nested-update', ...timings: number[]) => void }>;
export const Suspense = SUSPENSE as unknown as ExoticComponent<WithChildren & { fallback?: unknown; name?: string }>;
export const SuspenseList = SUSPENSE_LIST as unknown as ExoticComponent<WithChildren & { revealOrder?: string; tail?: string }>;
export const Activity = ACTIVITY as unknown as ExoticComponent<WithChildren & { mode?: 'visible' | 'hidden'; name?: string }>;
export const unstable_Activity = Activity;

export function cache<T extends (...args: any[]) => any>(fn: T): T {
  return fn;
}

export function captureOwnerStack(): string | null {
  return null;
}

export const __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE = { H: null, A: null, T: null, S: null };

export {
  act,
  Children,
  cloneElement,
  Component,
  createContext,
  createElement,
  createRef,
  forwardRef,
  Fragment,
  isValidElement,
  lazy,
  memo,
  PureComponent,
  startTransition,
  use,
  useActionState,
  useCallback,
  useContext,
  useDebugValue,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
};


const React = {
  act, Activity, cache, captureOwnerStack, Children, cloneElement, Component, createContext, createElement, createRef,
  forwardRef, Fragment, isValidElement, lazy, memo, Profiler, PureComponent, startTransition, StrictMode, Suspense,
  SuspenseList, unstable_Activity, use, useActionState, useCallback, useContext, useDebugValue, useDeferredValue,
  useEffect, useEffectEvent, useId, useImperativeHandle, useInsertionEffect, useLayoutEffect, useMemo, useOptimistic,
  useReducer, useRef, useState, useSyncExternalStore, useTransition, version,
  __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE,
};
export default React;
