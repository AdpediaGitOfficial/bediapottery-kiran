// DEVELOPMENT build (`ng serve`). Points at the local mock API, never at production.
// Writes to the production host are additionally blocked by the API interceptor in non-production builds.
export const environment = {
  production: false,
  apiUrl: 'http://localhost:4300',
};
