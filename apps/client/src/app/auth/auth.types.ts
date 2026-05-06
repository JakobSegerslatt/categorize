export type AuthUser = {
  userId: string;
  email: string;
  roles: string[];
};

export type LoginResponse = {
  accessToken: string;
  user: AuthUser;
};
