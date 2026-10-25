import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from '@/shared/components/ErrorBoundary';
import { UserSessionProvider } from '@/modules/user/context/UserSessionContext';
import { UserCartProvider } from '@/modules/user/context/UserCartContext';

export function AppProviders({ children }) {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <UserSessionProvider>
          <UserCartProvider>
            {children}
          </UserCartProvider>
        </UserSessionProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default AppProviders;
