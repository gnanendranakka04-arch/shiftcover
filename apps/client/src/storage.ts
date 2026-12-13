import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'

/**
 * Small key-value store for the session and language choice.
 * Web uses sessionStorage, so each browser tab has its own signed-in demo identity
 * (Ben in one tab, Asha in another) and a refresh keeps it. Native uses the device keychain.
 */
export const storage = {
  async get(key: string): Promise<string | null> {
    if (Platform.OS === 'web') return typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(key)
    return SecureStore.getItemAsync(key)
  },
  async set(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(key, value)
      return
    }
    await SecureStore.setItemAsync(key, value)
  },
  async remove(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(key)
      return
    }
    await SecureStore.deleteItemAsync(key)
  },
}
