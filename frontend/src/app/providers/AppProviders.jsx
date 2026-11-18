import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/shared/components/ErrorBoundary';
import { UserSessionProvider } from '@/modules/user/context/UserSessionContext';
import { UserCartProvider } from '@/modules/user/context/UserCartContext';
import { GroupOrderProvider } from '@/modules/user/context/GroupOrderContext';
import { ThemeProvider } from '@/core/providers/ThemeProvider';
import { SmoothScrollProvider } from '@/core/providers/SmoothScrollProvider';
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
        {/* Page changes run as transitions, so the current page stays up while the next one loads. */}
        <BrowserRouter future={{ v7_startTransition: true }}>
          <ThemeProvider>
            <SmoothScrollProvider>
              <ToastContainer>
                <UserSessionProvider>
                  <UserCartProvider>
                    <GroupOrderProvider>
                      {children}
                    </GroupOrderProvider>
                  </UserCartProvider>
                </UserSessionProvider>
              </ToastContainer>
            </SmoothScrollProvider>
          </ThemeProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default AppProviders;
