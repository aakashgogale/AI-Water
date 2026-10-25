import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/shared/components/ErrorBoundary';
import { UserSessionProvider } from '@/modules/user/context/UserSessionContext';
import { UserCartProvider } from '@/modules/user/context/UserCartContext';
import { ThemeProvider } from '@/core/providers/ThemeProvider';
import { ToastContainer } from '@/shared/ui/toast';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

export function AppProviders({ children }) {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <ThemeProvider>
            <ToastContainer>
              <UserSessionProvider>
                <UserCartProvider>
                  {children}
                </UserCartProvider>
              </UserSessionProvider>
            </ToastContainer>
          </ThemeProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default AppProviders;
