declare module 'firebase/app' {
    export interface FirebaseApp { readonly name: string }
    export function getApps(): FirebaseApp[];
    export function initializeApp(options: {
        apiKey?: string;
        authDomain?: string;
        projectId?: string;
        appId?: string;
    }, name?: string): FirebaseApp;
}

declare module 'firebase/auth' {
    import type { FirebaseApp } from 'firebase/app';

    export interface FirebaseUser {
        readonly displayName: string | null;
        getIdToken(): Promise<string>;
    }

    export interface UserCredential {
        readonly user: FirebaseUser;
    }

    export interface Auth { readonly app: FirebaseApp }
    export class GoogleAuthProvider {}

    export function getAuth(app?: FirebaseApp): Auth;
    export function signInWithPopup(auth: Auth, provider: GoogleAuthProvider): Promise<UserCredential>;
    export function signOut(auth: Auth): Promise<void>;
}
