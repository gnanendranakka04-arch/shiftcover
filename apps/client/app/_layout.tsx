import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { AppState, Platform } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { ApiError } from '../src/api/client'
import { I18nProvider } from '../src/i18n/i18n'
import { SessionProvider } from '../src/session'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // A definitive server answer (403, 404...) is not retried; network trouble is retried twice.
        retry: (failureCount, error) => !(error instanceof ApiError) && failureCount < 2,
        staleTime: 2_000,
        refetchOnWindowFocus: true,
        refetchIntervalInBackground: false,
      },
      mutations: { networkMode: 'always', retry: false },
    },
  })
}

export default function RootLayout() {
  const [queryClient] = useState(makeQueryClient)

  // On phones, treat the app coming to the foreground like a browser tab regaining focus.
  useEffect(() => {
    if (Platform.OS === 'web') return
    const subscription = AppState.addEventListener('change', status => focusManager.setFocused(status === 'active'))
    return () => subscription.remove()
  }, [])

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <I18nProvider>
            <StatusBar style="dark" />
            <Stack screenOptions={{ headerShown: false, title: 'ShiftCover demo' }} />
          </I18nProvider>
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  )
}
