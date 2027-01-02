import '../../screens/sgv_roles.dart';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:sms_autofill/sms_autofill.dart';

import '../../controllers/auth_controller.dart';
import '../../utils/constants.dart';
import '../../services/api_service.dart';
import 'terms_and_conditions_screen.dart';

class LoginScreen extends StatefulWidget {
  final bool astrology;
  const LoginScreen({Key? key, this.astrology = false}) : super(key: key);

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> with CodeAutoFill {
  final _formKey = GlobalKey<FormState>();
  final _phoneController = TextEditingController();
  final List<TextEditingController> _otpControllers = List.generate(
    6,
    (index) => TextEditingController(),
  );
  final List<FocusNode> _focusNodes = List.generate(6, (index) => FocusNode());
  final TextEditingController _autofillOtpController = TextEditingController();
  final FocusNode _autofillFocusNode = FocusNode();
  bool _otpSent = false;
  bool _isLoading = false;
  int _resendCooldown = 60;
  bool _canResend = false;

  @override
  void initState() {
    super.initState();
    if (!widget.astrology) return;
    _startResendCooldown();
    _autofillOtpController.addListener(_onAutofillOtpChanged);
    listenForCode(smsCodeRegexPattern: r'\d{6}');
  }

  @override
  void codeUpdated() {
    final receivedCode = code ?? '';
    final digits = receivedCode.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.length >= 6 && mounted && _otpSent) {
      final otp = digits.substring(0, 6);
      for (var i = 0; i < 6; i++) {
        _otpControllers[i].text = i < otp.length ? otp[i] : '';
      }
      if (mounted) setState(() {});
      _verifyOTP();
    }
  }

  @override
  void dispose() {
    if (widget.astrology) {
      cancel();
      unregisterListener();
    }
    _autofillOtpController.removeListener(_onAutofillOtpChanged);
    _autofillOtpController.dispose();
    _autofillFocusNode.dispose();
    _phoneController.dispose();
    for (var controller in _otpControllers) {
      controller.dispose();
    }
    for (var node in _focusNodes) {
      node.dispose();
    }
    super.dispose();
  }

  void _onAutofillOtpChanged() {
    final text = _autofillOtpController.text.replaceAll(RegExp(r'[^0-9]'), '');
    if (text.length > 6) {
      _autofillOtpController.text = text.substring(0, 6);
      _autofillOtpController.selection = TextSelection.collapsed(offset: 6);
    }
    final digits = text.length > 6 ? text.substring(0, 6) : text;
    for (var i = 0; i < 6; i++) {
      final digit = i < digits.length ? digits[i] : '';
      if (_otpControllers[i].text != digit) {
        _otpControllers[i].text = digit;
      }
    }
    if (mounted) setState(() {});
    if (digits.length == 6) {
      _verifyOTP();
    }
  }

  void _startResendCooldown() {
    _canResend = false;
    _resendCooldown = 60;
    setState(() {});

    Future.delayed(const Duration(seconds: 1), () {
      if (mounted) {
        _updateCooldown();
      }
    });
  }

  void _updateCooldown() {
    if (_resendCooldown > 0) {
      setState(() {
        _resendCooldown--;
      });
      Future.delayed(const Duration(seconds: 1), () {
        if (mounted) {
          _updateCooldown();
        }
      });
    } else {
      setState(() {
        _canResend = true;
      });
    }
  }

  Future<void> _sendOTP() async {
    if (!_formKey.currentState!.validate()) return;
    if (_phoneController.text.trim().length < 10) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please enter a valid phone number'),
          backgroundColor: AppColors.errorRed,
        ),
      );
      return;
    }

    final phoneNumber = _phoneController.text.trim();
    print('📱 [LoginScreen] Sending OTP request for phone: $phoneNumber');

    setState(() {
      _isLoading = true;
    });

    final authController = Provider.of<AuthController>(context, listen: false);

    print('📱 [LoginScreen] Calling authController.sendOtpAstrologer...');
    final success = await authController.sendOtpAstrologer(
      phoneNumber: phoneNumber,
    );
    print('📱 [LoginScreen] OTP send result: $success');

    if (mounted) {
      setState(() {
        _isLoading = false;
      });

      if (success) {
        setState(() {
          _otpSent = true;
        });
        _startResendCooldown();
        WidgetsBinding.instance.addPostFrameCallback((_) {
          Future.delayed(const Duration(milliseconds: 900), () {
            if (mounted && _otpSent && _autofillFocusNode.canRequestFocus) {
              _autofillFocusNode.requestFocus();
            }
          });
        });
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('OTP sent successfully'),
            backgroundColor: Colors.green,
            duration: Duration(seconds: 5),
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(authController.error ?? 'Failed to send OTP'),
            backgroundColor: AppColors.errorRed,
          ),
        );
      }
    }
  }

  Future<void> _verifyOTP() async {
    if (_isLoading) return;
    final otpCode = _otpControllers.map((c) => c.text).join();
    if (otpCode.length != 6) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please enter complete OTP'),
          backgroundColor: AppColors.errorRed,
        ),
      );
      return;
    }

    setState(() {
      _isLoading = true;
    });

    final authController = Provider.of<AuthController>(context, listen: false);
    final phoneNumber = _phoneController.text.trim();

    try {
      final success = await authController.verifyOtpAstrologer(
        phoneNumber: phoneNumber,
        otpCode: otpCode,
      );

      if (success && mounted) {
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(builder: (_) => RoleChooser(phone: phoneNumber)),
        );
      } else if (mounted) {
        setState(() {
          _isLoading = false;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(authController.error ?? 'OTP verification failed'),
            backgroundColor: AppColors.errorRed,
          ),
        );
      }
    } on AstrologerNotFoundException {
      // Astrologer not found - navigate to registration screen
      if (mounted) {
        setState(() {
          _isLoading = false;
        });
        print(
          '📝 Astrologer not found, navigating to terms & conditions with phone: $phoneNumber',
        );
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(
            builder: (context) =>
                TermsAndConditionsScreen(phoneNumber: phoneNumber),
          ),
        );
      }
    } catch (e) {
      // Handle other errors
      if (mounted) {
        setState(() {
          _isLoading = false;
        });
        final errorMessage =
            authController.error ??
            (e.toString().contains('Failed to verify OTP')
                ? e.toString().replaceAll('Exception: ', '')
                : 'OTP verification failed. Please try again.');
        print('❌ OTP Verification Error: $e');
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(errorMessage),
            backgroundColor: AppColors.errorRed,
            duration: const Duration(seconds: 5),
          ),
        );
      }
    }
  }

  Future<void> _resendOTP() async {
    if (!_canResend) return;
    await _sendOTP();
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.astrology) return const ProviderPortal();
    return Scaffold(
      appBar: AppBar(backgroundColor: AppColors.white, elevation: 0),
      backgroundColor: AppColors.white,
      body: SafeArea(
        child: Consumer<AuthController>(
          builder: (context, authController, child) {
            return Stack(
              children: [
                SingleChildScrollView(
                  padding: const EdgeInsets.all(AppSizes.paddingLarge),
                  child: Form(
                    key: _formKey,
                    child: AutofillGroup(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const SizedBox(height: 60),

                          // Logo/Title
                          Image.asset(
                            'assets/Logo2.png',
                            width: 80,
                            height: 80,
                          ),
                          const SizedBox(height: AppSizes.paddingMedium),

                          Text(
                            'Welcome Back',
                            style: AppStyles.headingStyle,
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: AppSizes.paddingSmall),

                          Text(
                            'Sign in to your professional astrologer account',
                            style: AppStyles.captionStyle,
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: 60),

                          // Phone Number Field (Always Visible)
                          TextFormField(
                            controller: _phoneController,
                            keyboardType: TextInputType.phone,
                            autofillHints: const [
                              AutofillHints.telephoneNumber,
                            ],
                            enabled: !_otpSent, // Disable after OTP is sent
                            decoration: AppStyles.textFieldDecoration.copyWith(
                              labelText: 'Phone Number',
                              hintText: 'Enter your phone number',
                              prefixIcon: const Icon(
                                Icons.phone,
                                color: AppColors.grey,
                              ),
                            ),
                            validator: (value) {
                              if (value == null || value.isEmpty) {
                                return 'Please enter your phone number';
                              }
                              if (value.trim().length < 10) {
                                return 'Please enter a valid phone number';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: AppSizes.paddingLarge),

                          // Send OTP Button (Visible when OTP not sent)
                          if (!_otpSent)
                            ElevatedButton(
                              onPressed:
                                  (_isLoading || authController.isLoading)
                                  ? null
                                  : _sendOTP,
                              style: AppStyles.primaryButtonStyle,
                              child: (_isLoading || authController.isLoading)
                                  ? const SizedBox(
                                      height: 20,
                                      width: 20,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        valueColor:
                                            AlwaysStoppedAnimation<Color>(
                                              AppColors.white,
                                            ),
                                      ),
                                    )
                                  : const Text(
                                      'Send OTP',
                                      style: AppStyles.buttonStyle,
                                    ),
                            ),

                          if (!_otpSent)
                            TextButton(
                              onPressed: _isLoading
                                  ? null
                                  : () => Navigator.of(context).push(
                                      MaterialPageRoute(
                                        builder: (_) => ProviderPortal(
                                          phone: _phoneController.text.trim(),
                                        ),
                                      ),
                                    ),
                              child: const Text('Sri G Vedic partner sign-in'),
                            ),
                          // OTP Section (Visible after OTP is sent)
                          if (_otpSent) ...[
                            const SizedBox(height: AppSizes.paddingMedium),
                            // OTP Input Fields
                            Text(
                              'Enter OTP sent to ${_phoneController.text}',
                              style: AppStyles.bodyStyle,
                              textAlign: TextAlign.center,
                            ),
                            const SizedBox(height: AppSizes.paddingLarge),

                            // OTP Input: invisible field for SMS/OS autofill, 6 boxes for display
                            Stack(
                              alignment: Alignment.center,
                              clipBehavior: Clip.none,
                              children: [
                                Positioned(
                                  left: 0,
                                  right: 0,
                                  top: 0,
                                  height: 48,
                                  child: Opacity(
                                    opacity: 0.01,
                                    child: TextField(
                                      controller: _autofillOtpController,
                                      focusNode: _autofillFocusNode,
                                      keyboardType: TextInputType.number,
                                      maxLength: 6,
                                      inputFormatters: [
                                        FilteringTextInputFormatter.digitsOnly,
                                      ],
                                      autofillHints: const [
                                        AutofillHints.oneTimeCode,
                                      ],
                                      enableInteractiveSelection: true,
                                      decoration: const InputDecoration(
                                        border: InputBorder.none,
                                        contentPadding: EdgeInsets.zero,
                                        isDense: true,
                                      ),
                                    ),
                                  ),
                                ),
                                Row(
                                  mainAxisAlignment:
                                      MainAxisAlignment.spaceEvenly,
                                  children: List.generate(6, (index) {
                                    return SizedBox(
                                      width: 45,
                                      height: 55,
                                      child: TextFormField(
                                        controller: _otpControllers[index],
                                        focusNode: _focusNodes[index],
                                        textAlign: TextAlign.center,
                                        keyboardType: TextInputType.number,
                                        maxLength: 1,
                                        inputFormatters: [
                                          FilteringTextInputFormatter
                                              .digitsOnly,
                                        ],
                                        style: const TextStyle(
                                          fontSize: 24,
                                          fontWeight: FontWeight.bold,
                                          color: AppColors.black,
                                          letterSpacing: 0,
                                        ),
                                        decoration: InputDecoration(
                                          counterText: '',
                                          contentPadding: EdgeInsets.zero,
                                          filled: true,
                                          fillColor: Colors.white,
                                          border: OutlineInputBorder(
                                            borderRadius: BorderRadius.circular(
                                              8,
                                            ),
                                            borderSide: const BorderSide(
                                              color: AppColors.grey,
                                              width: 1,
                                            ),
                                          ),
                                          enabledBorder: OutlineInputBorder(
                                            borderRadius: BorderRadius.circular(
                                              8,
                                            ),
                                            borderSide: const BorderSide(
                                              color: AppColors.grey,
                                              width: 1,
                                            ),
                                          ),
                                          focusedBorder: OutlineInputBorder(
                                            borderRadius: BorderRadius.circular(
                                              8,
                                            ),
                                            borderSide: const BorderSide(
                                              color: AppColors.primaryRed,
                                              width: 2,
                                            ),
                                          ),
                                        ),
                                        onChanged: (value) {
                                          if (value.isNotEmpty && index < 5) {
                                            _focusNodes[index + 1]
                                                .requestFocus();
                                          } else if (value.isEmpty &&
                                              index > 0) {
                                            _focusNodes[index - 1]
                                                .requestFocus();
                                          }
                                          final full = _otpControllers
                                              .map((c) => c.text)
                                              .join();
                                          if (_autofillOtpController.text !=
                                              full) {
                                            _autofillOtpController
                                                .removeListener(
                                                  _onAutofillOtpChanged,
                                                );
                                            _autofillOtpController.text = full;
                                            _autofillOtpController.selection =
                                                TextSelection.collapsed(
                                                  offset: full.length,
                                                );
                                            _autofillOtpController.addListener(
                                              _onAutofillOtpChanged,
                                            );
                                          }
                                          if (value.isNotEmpty && index == 5) {
                                            final allFilled = _otpControllers
                                                .every(
                                                  (c) => c.text.isNotEmpty,
                                                );
                                            if (allFilled) _verifyOTP();
                                            _focusNodes[index].unfocus();
                                          }
                                        },
                                      ),
                                    );
                                  }),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            GestureDetector(
                              onTap: () => _autofillFocusNode.requestFocus(),
                              child: Text(
                                'Auto-fill from SMS',
                                style: AppStyles.bodyStyle.copyWith(
                                  color: AppColors.primaryRed,
                                  decoration: TextDecoration.none,
                                ),
                              ),
                            ),
                            const SizedBox(height: AppSizes.paddingLarge),

                            // Resend OTP
                            Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Text(
                                  "Didn't receive OTP? ",
                                  style: AppStyles.bodyStyle,
                                ),
                                if (_canResend)
                                  TextButton(
                                    onPressed: _resendOTP,
                                    style: TextButton.styleFrom(
                                      padding: EdgeInsets.zero,
                                      minimumSize: Size.zero,
                                      tapTargetSize:
                                          MaterialTapTargetSize.shrinkWrap,
                                    ),
                                    child: Text(
                                      'Resend',
                                      style: AppStyles.linkStyle.copyWith(
                                        decoration: TextDecoration.none,
                                      ),
                                    ),
                                  )
                                else
                                  Text(
                                    'Resend in $_resendCooldown s',
                                    style: AppStyles.bodyStyle.copyWith(
                                      color: AppColors.grey,
                                    ),
                                  ),
                              ],
                            ),
                            const SizedBox(height: AppSizes.paddingLarge),

                            // Verify OTP Button
                            ElevatedButton(
                              onPressed:
                                  (_isLoading || authController.isLoading)
                                  ? null
                                  : _verifyOTP,
                              style: AppStyles.primaryButtonStyle,
                              child: (_isLoading || authController.isLoading)
                                  ? const SizedBox(
                                      height: 20,
                                      width: 20,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        valueColor:
                                            AlwaysStoppedAnimation<Color>(
                                              AppColors.white,
                                            ),
                                      ),
                                    )
                                  : const Text(
                                      'Verify OTP',
                                      style: AppStyles.buttonStyle,
                                    ),
                            ),
                            const SizedBox(height: AppSizes.paddingMedium),

                            // Change Phone Number
                            TextButton(
                              onPressed: () {
                                setState(() {
                                  _otpSent = false;
                                  for (var controller in _otpControllers) {
                                    controller.clear();
                                  }
                                });
                              },
                              style: TextButton.styleFrom(
                                padding: EdgeInsets.zero,
                                minimumSize: Size.zero,
                                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                              ),
                              child: Text(
                                'Change Phone Number',
                                style: AppStyles.linkStyle.copyWith(
                                  decoration: TextDecoration.none,
                                ),
                              ),
                            ),
                          ],
                          const SizedBox(height: AppSizes.paddingLarge),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}
