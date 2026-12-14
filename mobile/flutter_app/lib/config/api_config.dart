class ApiConfig {
  static const String serverDomain = String.fromEnvironment(
    'SERVER_DOMAIN',
    defaultValue: 'mybarber.es',
  );

  static const String httpsPort = String.fromEnvironment(
    'HTTPS_PORT',
    defaultValue: '443',
  );

  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://mybarber.es/api/v1',
  );
}
